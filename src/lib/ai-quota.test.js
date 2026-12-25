import { test, expect } from "bun:test";
import { readQuotaReply, quotaMessageKey, isQuotaBlock } from "./ai-quota";

test("an explicit yes is the only thing that allows a model call", () => {
  expect(readQuotaReply({ allowed: true, remaining: 3 }, null)).toEqual({ allowed: true });
});

test("limits come back as distinct codes", () => {
  expect(readQuotaReply({ allowed: false, reason: "user" }, null)).toEqual({ allowed: false, code: "quota_user" });
  expect(readQuotaReply({ allowed: false, reason: "global" }, null)).toEqual({ allowed: false, code: "quota_global" });
});

test("a failed or odd quota reply never allows a model call", () => {
  const failed = { allowed: false, code: "quota_check_failed" };
  expect(readQuotaReply(null, null)).toEqual(failed);
  expect(readQuotaReply({ allowed: true }, { message: "permission denied" })).toEqual(failed);
  expect(readQuotaReply({ allowed: "true" }, null)).toEqual(failed);
  expect(readQuotaReply({ allowed: false, reason: "other" }, null)).toEqual(failed);
  expect(readQuotaReply([{ allowed: true }], null)).toEqual(failed);
  expect(isQuotaBlock("quota_check_failed")).toBe(false);
});

test("each blocked call shows its own message; a blocked compare shows none", () => {
  expect(quotaMessageKey("quota_user", "label")).toBe("quota.labelUser");
  expect(quotaMessageKey("quota_user", "menu_page")).toBe("quota.menuUser");
  expect(quotaMessageKey("quota_global", "label")).toBe("quota.global");
  expect(quotaMessageKey("quota_global", "menu_page")).toBe("quota.global");
  expect(quotaMessageKey("quota_user", "compare")).toBeNull();
  expect(quotaMessageKey("quota_global", "compare")).toBeNull();
});
