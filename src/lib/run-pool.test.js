import { test, expect } from "bun:test";
import { runPool } from "./run-pool";

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("never more than three at once, and every item runs", async () => {
  let running = 0;
  let peak = 0;
  const done = [];
  await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await tick(n % 2 ? 15 : 3);
    running--;
    done.push(n);
  });
  expect(peak).toBe(3);
  expect([...done].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(done).not.toEqual([1, 2, 3, 4, 5, 6, 7]); // finished out of order
});

test("a throwing worker stops new work and the error is rethrown", async () => {
  const started = [];
  await expect(
    runPool([1, 2, 3, 4, 5, 6], 2, async (n) => {
      started.push(n);
      await tick(2);
      if (n === 1) throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  expect(started.length).toBeLessThan(6);
});
