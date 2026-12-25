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

/* ------------------------------------------------------------------ *
 * App-wide usage alert. Server-only information: the reply fields it is
 * read from (global_used, alert) are never returned to the browser.
 * ------------------------------------------------------------------ */

export type QuotaAlert = { alert: "near" | "capped"; globalUsed: number };

/**
 * Shown in the alert text only. The cap itself is enforced by the database
 * function consume_ai_quota (c_global_limit); keep the two in step.
 */
export const QUOTA_GLOBAL_LIMIT_SHOWN = 200;

/** The alert a quota reply carries, or null. The owner's replies never carry one. */
export function readQuotaAlert(data: unknown): QuotaAlert | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const reply = data as Record<string, unknown>;
  const alert = reply["alert"];
  if (alert !== "near" && alert !== "capped") return null;
  const used = reply["global_used"];
  return { alert, globalUsed: typeof used === "number" && Number.isFinite(used) ? used : 0 };
}

/**
 * What is sent to Sentry for an alert. The fingerprint carries the UTC date,
 * so each day opens at most one new issue of each kind. No email, no user id.
 */
export function quotaAlertEvent(alert: QuotaAlert, kind: QuotaKind, now: Date = new Date()) {
  return {
    message: `Wine Diary AI usage: ${alert.globalUsed} of ${QUOTA_GLOBAL_LIMIT_SHOWN} app-wide calls in the last 24 hours`,
    tags: { quota_alert: alert.alert },
    fingerprint: ["ai-quota", alert.alert, now.toISOString().slice(0, 10)],
    extra: { global_used: alert.globalUsed, kind },
  };
}

