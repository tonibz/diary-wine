import { test, expect, afterEach } from "bun:test";
import { evalJudgementHandler, evalOverviewHandler, evalRecognitionHandler, EVAL_NOT_AVAILABLE } from "./eval.server";
import { OWNER_USER_ID } from "./owner.server";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/** A Supabase stand-in that records every database or storage access. */
function trackingClient(onTouch = () => {}) {
  const touched = [];
  const empty = { data: [], error: null };
  const chain = new Proxy(function () {}, {
    get: (_t, prop) => (prop === "then" ? (resolve) => resolve(empty) : prop === "maybeSingle" ? async () => ({ data: { id: "done" }, error: null }) : () => chain),
    apply: () => chain,
  });
  const client = {
    from: (table) => { touched.push(`from:${table}`); onTouch(); return chain; },
    storage: { from: (bucket) => { touched.push(`storage:${bucket}`); return chain; } },
    rpc: (fn) => { touched.push(`rpc:${fn}`); return chain; },
  };
  return { client, touched };
}
function trackFetch() {
  const calls = [];
  globalThis.fetch = async (...args) => { calls.push(args); throw new Error("no network in tests"); };
  return calls;
}
const RID = "00000000-0000-4000-8000-000000000001";
const STRANGER = "11111111-1111-4111-8111-111111111111";

test("a non-owner is refused by runEvalRecognition with no database read or model call", async () => {
  const fetches = trackFetch();
  const { client, touched } = trackingClient();
  await expect(evalRecognitionHandler({ recognitionId: RID, condition: "B_current_front" }, { supabase: client, userId: STRANGER }))
    .rejects.toThrow(EVAL_NOT_AVAILABLE);
  expect(touched).toEqual([]);
  expect(fetches.length).toBe(0);
});

test("a non-owner is refused by runEvalJudgement with no database read or model call", async () => {
  const fetches = trackFetch();
  const { client, touched } = trackingClient();
  await expect(evalJudgementHandler({ recognitionId: RID }, { supabase: client, userId: STRANGER })).rejects.toThrow(EVAL_NOT_AVAILABLE);
  expect(touched).toEqual([]);
  expect(fetches.length).toBe(0);
});

test("a non-owner gets 'not available' from getEvalOverview with no database read", async () => {
  const fetches = trackFetch();
  const { client, touched } = trackingClient();
  expect(await evalOverviewHandler({ supabase: client, userId: STRANGER })).toEqual({ available: false });
  expect(touched).toEqual([]);
  expect(fetches.length).toBe(0);
});

test("the owner passes the check in all three", async () => {
  trackFetch();
  const owner = (t) => ({ supabase: t.client, userId: OWNER_USER_ID });
  const a = trackingClient();
  expect(await evalRecognitionHandler({ recognitionId: RID, condition: "B_current_front" }, owner(a))).toEqual({ skipped: true });
  expect(a.touched).toContain("from:eval_runs");
  const b = trackingClient();
  expect(await evalJudgementHandler({ recognitionId: RID }, owner(b))).toEqual({ skipped: true });
  expect(b.touched).toContain("from:eval_judgements");
  const c = trackingClient();
  expect(await evalOverviewHandler(owner(c))).toMatchObject({ available: true, recognitions: [], runs: [], judgements: [] });
  expect(c.touched).toContain("from:recognitions");
});
