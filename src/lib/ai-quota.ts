/**
 * Daily usage limits for the paid model calls. The limits themselves live in
 * the database function consume_ai_quota; this file only reads its reply and
 * names the messages. Pure, so it is shared by server functions and screens.
 */
export type QuotaKind = "label" | "menu_page" | "compare";

/** Blocked by a limit. Distinct from an ordinary, retryable failure. */
export type QuotaBlockCode = "quota_user" | "quota_global";
/** The limit could not be checked at all: no model call is made, the user may retry. */
export type QuotaCode = QuotaBlockCode | "quota_check_failed";

export type QuotaOutcome = { allowed: true } | { allowed: false; code: QuotaCode };

/** Anything that is not an explicit yes or an explicit limit fails closed. */
export function readQuotaReply(data: unknown, error: unknown): QuotaOutcome {
  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { allowed: false, code: "quota_check_failed" };
  }
  const reply = data as Record<string, unknown>;
  if (reply["allowed"] === true) return { allowed: true };
  if (reply["allowed"] === false && reply["reason"] === "user") {
    return { allowed: false, code: "quota_user" };
  }
  if (reply["allowed"] === false && reply["reason"] === "global") {
    return { allowed: false, code: "quota_global" };
  }
  return { allowed: false, code: "quota_check_failed" };
}

export function isQuotaBlock(code: string | null | undefined): code is QuotaBlockCode {
  return code === "quota_user" || code === "quota_global";
}

/**
 * Translation key for a blocked call, or null when nothing should be shown: a
 * blocked comparison never blocks a save, it falls back to asking the user.
 */
export function quotaMessageKey(code: QuotaBlockCode, kind: QuotaKind): string | null {
  if (kind === "compare") return null;
  if (code === "quota_global") return "quota.global";
  return kind === "label" ? "quota.labelUser" : "quota.menuUser";
}
