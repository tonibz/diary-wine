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

/** The one database call this module makes, with the service-role client. */
type QuotaRpc = (fn: "consume_ai_quota", args: { _user_id: string; _kind: QuotaKind }) => PromiseLike<{ data: unknown; error: unknown }>;
export type QuotaAdmin = { rpc: QuotaRpc };

/**
 * Replaceable in tests; production uses the real sender, a 3 s ceiling and the
 * service-role client, loaded inside the call so it never reaches the browser.
 */
export type QuotaDeps = { send?: SendEvent; alertTimeoutMs?: number; now?: Date; loadAdmin?: () => Promise<QuotaAdmin> };

async function loadServiceRoleClient(): Promise<QuotaAdmin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Touching the client builds it now, so a missing key fails here, inside the check.
  const rpc = supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as QuotaRpc;
  return { rpc };
}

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
 * Spend one unit of the caller's daily allowance. `userId` must be the verified
 * id from requireSupabaseAuth's context, never from request input. The database
 * function only runs for the service role, so it is called with that client.
 * Call it immediately before the model request and after any cache lookup, so a
 * cache hit costs nothing.
 *
 * If the check itself fails or stalls, or the service-role client is not
 * configured, the answer is "do not call the model":
 * an unmetered call is worse than a retry. The failure goes to Sentry.
 *
 * Only the outcome leaves this function: the app-wide count and the alert in
 * the database reply are used here and never returned towards the browser.
 */
export async function consumeAiQuota(
  userId: string,
  kind: QuotaKind,
  where: string,
  deps: QuotaDeps = {},
): Promise<QuotaOutcome> {
  const send = deps.send ?? captureServerError;
  try {
    if (!userId) throw new Error("consumeAiQuota needs the verified user id");
    const { data, error } = await withTimeout(
      (async () => {
        const admin = await (deps.loadAdmin ?? loadServiceRoleClient)();
        return await admin.rpc("consume_ai_quota", { _user_id: userId, _kind: kind });
      })(),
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
