import { test, expect } from "bun:test";
import { quotaAlertEvent, readQuotaAlert } from "./ai-quota";
import { consumeAiQuota, sendQuotaAlert } from "./ai-quota.server";

const USER = "11111111-1111-4111-8111-111111111111";
const client = (data, error = null) => ({ rpc: async () => ({ data, error }) });
const via = (admin) => async () => admin;
const recorder = () => {
  const sent = [];
  return { sent, send: async (thrown, extra, options) => void sent.push({ thrown, extra, options }) };
};
const NOW = new Date("2026-12-25T03:13:00Z");

test("near: the call is allowed and one alert is sent", async () => {
  const r = recorder();
  const reply = { allowed: true, remaining: 12, global_used: 150, alert: "near" };
  const outcome = await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(reply)), send: r.send, now: NOW });
  expect(outcome).toEqual({ allowed: true });
  expect(r.sent.length).toBe(1);
  const [{ thrown, extra, options }] = r.sent;
  expect(thrown.message).toBe("Wine Diary AI usage: 150 of 200 app-wide calls in the last 24 hours");
  expect(options.level).toBe("error");
  expect(options.tags).toEqual({ quota_alert: "near" });
  expect(extra).toEqual({ global_used: 150, kind: "label" }); // nothing personal
});

test("capped: the call is blocked as global and one alert is sent", async () => {
  const r = recorder();
  const reply = { allowed: false, reason: "global", global_used: 200, alert: "capped" };
  const outcome = await consumeAiQuota(USER, "menu_page", "test", { loadAdmin: via(client(reply)), send: r.send, now: NOW });
  expect(outcome).toEqual({ allowed: false, code: "quota_global" });
  expect(r.sent.length).toBe(1);
  expect(r.sent[0].options.tags).toEqual({ quota_alert: "capped" });
  expect(r.sent[0].options.fingerprint).toEqual(["ai-quota", "capped", "2026-12-25"]);
  expect(r.sent[0].extra).toEqual({ global_used: 200, kind: "menu_page" });
});

test("no alert: nothing is sent, allowed or blocked for the user", async () => {
  const r = recorder();
  const ok = { allowed: true, remaining: 20, global_used: 37, alert: null };
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(ok)), send: r.send })).toEqual({ allowed: true });
  const blocked = { allowed: false, reason: "user", global_used: 180, alert: null };
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(blocked)), send: r.send })).toEqual({
    allowed: false,
    code: "quota_user",
  });
  expect(r.sent.length).toBe(0);
  expect(readQuotaAlert(ok)).toBeNull();
  expect(readQuotaAlert({ allowed: true, alert: "soon", global_used: 1 })).toBeNull();
});

test("the owner's replies never raise an alert", async () => {
  const r = recorder();
  const allowed = { allowed: true, remaining: 5, alert: null };
  expect(await consumeAiQuota(USER, "compare", "test", { loadAdmin: via(client(allowed)), send: r.send })).toEqual({ allowed: true });
  const ceiling = { allowed: false, reason: "user", alert: null };
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(ceiling)), send: r.send })).toEqual({
    allowed: false,
    code: "quota_user",
  });
  expect(r.sent.length).toBe(0);
});

test("the fingerprint is one per kind per UTC day", () => {
  const near = { alert: "near", globalUsed: 150 };
  expect(quotaAlertEvent(near, "label", new Date("2026-12-25T00:00:00Z")).fingerprint).toEqual([
    "ai-quota", "near", "2026-12-25",
  ]);
  // same day, later, another kind of call: same issue
  expect(quotaAlertEvent({ alert: "near", globalUsed: 199 }, "compare", new Date("2026-12-25T23:59:59Z")).fingerprint)
    .toEqual(["ai-quota", "near", "2026-12-25"]);
  // 01:30 in Madrid on the 26th is still the 25th in UTC
  expect(quotaAlertEvent(near, "label", new Date("2026-12-26T01:30:00+02:00")).fingerprint[2]).toBe("2026-12-25");
  expect(quotaAlertEvent(near, "label", new Date("2026-12-26T00:00:00Z")).fingerprint[2]).toBe("2026-12-26");
  expect(quotaAlertEvent({ alert: "capped", globalUsed: 200 }, "label", NOW).fingerprint[1]).toBe("capped");
});

test("a Sentry failure does not change the result", async () => {
  const reply = { allowed: true, remaining: 3, global_used: 160, alert: "near" };
  const send = async () => {
    throw new Error("sentry is down");
  };
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(reply)), send })).toEqual({ allowed: true });
  const capped = { allowed: false, reason: "global", global_used: 200, alert: "capped" };
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(capped)), send })).toEqual({
    allowed: false,
    code: "quota_global",
  });
});

test("a Sentry stall is cut off and does not change the result", async () => {
  const reply = { allowed: true, remaining: 3, global_used: 160, alert: "near" };
  const send = () => new Promise(() => {}); // never settles
  const started = Date.now();
  const outcome = await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(reply)), send, alertTimeoutMs: 40 });
  expect(outcome).toEqual({ allowed: true });
  expect(Date.now() - started).toBeLessThan(1000);
  await sendQuotaAlert(reply, "label", { send, alertTimeoutMs: 20 }); // resolves, never throws
});

test("a failed quota check still fails closed, with or without Sentry", async () => {
  const r = recorder();
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin: via(client(null, { message: "permission denied" })), send: r.send }))
    .toEqual({ allowed: false, code: "quota_check_failed" });
  expect(r.sent.length).toBe(1);
  expect(r.sent[0].options).toBeUndefined(); // an ordinary error report, as before
});

test("the verified user id and kind are passed to the server-only check", async () => {
  const calls = [];
  const admin = { rpc: async (fn, args) => { calls.push({ fn, args }); return { data: { allowed: true, remaining: 4 }, error: null }; } };
  expect(await consumeAiQuota(USER, "menu_page", "test", { loadAdmin: via(admin), send: recorder().send })).toEqual({ allowed: true });
  expect(calls).toEqual([{ fn: "consume_ai_quota", args: { _user_id: USER, _kind: "menu_page" } }]);
});

test("a missing service-role client fails closed and is reported", async () => {
  const r = recorder();
  const loadAdmin = async () => { throw new Error("Missing Supabase environment variable(s): SUPABASE_SERVICE_ROLE_KEY"); };
  expect(await consumeAiQuota(USER, "label", "test", { loadAdmin, send: r.send })).toEqual({ allowed: false, code: "quota_check_failed" });
  expect(r.sent.length).toBe(1);
  expect(r.sent[0].extra).toEqual({ where: "test", kind: "label" });
});

test("no user id: no database call, fails closed and is reported", async () => {
  const r = recorder();
  let called = false;
  const admin = { rpc: async () => { called = true; return { data: { allowed: true }, error: null }; } };
  expect(await consumeAiQuota("", "compare", "test", { loadAdmin: via(admin), send: r.send })).toEqual({ allowed: false, code: "quota_check_failed" });
  expect(called).toBe(false);
  expect(r.sent.length).toBe(1);
});
