import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { captureServerError } from "@/lib/sentry.server";
import { withTimeout } from "@/lib/with-timeout";
import { readQuotaReply, type QuotaKind, type QuotaOutcome } from "@/lib/ai-quota";

/**
 * Spend one unit of the caller's daily allowance. Must run with the user's own
 * client (the database function reads auth.uid()), immediately before the model
 * request and after any cache lookup, so a cache hit costs nothing.
 *
 * If the check itself fails or stalls, the answer is "do not call the model":
 * an unmetered call is worse than a retry. The failure goes to Sentry.
 */
export async function consumeAiQuota(
  supabase: SupabaseClient<Database>,
  kind: QuotaKind,
  where: string,
): Promise<QuotaOutcome> {
  try {
    const { data, error } = await withTimeout(
      (async () => await supabase.rpc("consume_ai_quota", { _kind: kind }))(),
      10_000,
      "The usage check took too long",
    );
    const outcome = readQuotaReply(data, error);
    if (!outcome.allowed && outcome.code === "quota_check_failed") {
      await captureServerError(error ?? new Error("consume_ai_quota returned an unexpected reply"), {
        where,
        kind,
      });
    }
    return outcome;
  } catch (e) {
    await captureServerError(e, { where, kind });
    return { allowed: false, code: "quota_check_failed" };
  }
}

/** Internal English text for a blocked result; screens show their own copy from the code. */
export const QUOTA_ERROR_TEXT = {
  quota_user: "Daily limit reached",
  quota_global: "The service is at its daily capacity",
  quota_check_failed: "Could not check the usage limit",
} as const;
