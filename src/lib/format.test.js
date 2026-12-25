import { test, expect } from "bun:test";
import { formatDate, toDate } from "./format";

test("DATE strings format as the same local calendar day in every timezone", () => {
  const date = toDate("2026-12-24");
  expect(date?.getFullYear()).toBe(2026);
  expect(date?.getMonth()).toBe(11);
  expect(date?.getDate()).toBe(24);
  expect(formatDate("2026-12-24")).toBe("24 December 2026");
});

test("full timestamps retain their existing instant semantics", () => {
  const value = "2026-12-24T23:30:00.000Z";
  expect(toDate(value)?.getTime()).toBe(Date.parse(value));
  expect(formatDate(value)).toBe(
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value)),
  );
});
