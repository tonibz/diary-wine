import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { captureServerError, type ServerEventOptions } from "@/lib/sentry.server";
import { withTimeout } from "@/lib/with-timeout";
import {
  quotaAlertEvent,
  readQuotaAlert,
  readQuotaReply,
  type QuotaKind,
  type QuotaOutcome,
} from "@/lib/ai-quota";

type SendEvent = (
  thrown: unknown,
  context?: Record<string, unknown>,
  options?: ServerEventOptions,
) => Promise<void>;

/** Replaceable in tests; production uses the real sender and a 3 s ceiling. */
export type QuotaDeps = { send?: SendEvent; alertTimeoutMs?: number; now?: Date };

/**
 * Tell Sentry that app-wide usage is near, or at, the daily cap. Awaited
 * rather than detached, because a Worker may drop a promise nobody waits for,
 * but bounded: it can never throw, and never holds the request for more than
 * the timeout. The quota decision is already made by the time this runs.
 */
export async function sendQuotaAlert(
  data: unknown,
  kind: QuotaKind,
  deps: QuotaDeps = {},
): Promise<void> {
  try {
    const alert = readQuotaAlert(data);
    if (!alert) return;
    const event = quotaAlertEvent(alert, kind, deps.now ?? new Date());
    const error = new Error(event.message);
    error.name = "AiQuotaAlert";
    await withTimeout(
      (deps.send ?? captureServerError)(error, event.extra, {
        level: "error",
        tags: event.tags,
        fingerprint: event.fingerprint,
      }),
      deps.alertTimeoutMs ?? 3_000,
      "The usage alert took too long",
    );
  } catch {
    // An alert that cannot be sent must never cost the user their scan.
  }
}

/**
 * Spend one unit of the caller's daily allowance. Must run with the user's own
 * client (the database function reads auth.uid()), immediately before the model
 * request and after any cache lookup, so a cache hit costs nothing.
 *
 * If the check itself fails or stalls, the answer is "do not call the model":
 * an unmetered call is worse than a retry. The failure goes to Sentry.
 *
 * Only the outcome leaves this function: the app-wide count and the alert in
 * the database reply are used here and never returned towards the browser.
 */
export async function consumeAiQuota(
  supabase: Pick<SupabaseClient<Database>, "rpc">,
  kind: QuotaKind,
  where: string,
  deps: QuotaDeps = {},
): Promise<QuotaOutcome> {
  const send = deps.send ?? captureServerError;
  try {
    const { data, error } = await withTimeout(
      (async () => await supabase.rpc("consume_ai_quota", { _kind: kind }))(),
      10_000,
      "The usage check took too long",
    );
    const outcome = readQuotaReply(data, error);
    if (!outcome.allowed && outcome.code === "quota_check_failed") {
      await send(error ?? new Error("consume_ai_quota returned an unexpected reply"), { where, kind });
      return outcome;
    }
    await sendQuotaAlert(data, kind, deps);
    return outcome;
  } catch (e) {
    try {
      await send(e, { where, kind });
    } catch {
      /* reporting must not change the answer */
    }
    return { allowed: false, code: "quota_check_failed" };
  }
}

/** Internal English text for a blocked result; screens show their own copy from the code. */
export const QUOTA_ERROR_TEXT = {
  quota_user: "Daily limit reached",
  quota_global: "The service is at its daily capacity",
  quota_check_failed: "Could not check the usage limit",
} as const;
