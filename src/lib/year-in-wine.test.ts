// @ts-expect-error Bun provides this test module at runtime without installed type declarations.
import { expect, test } from "bun:test";
import type { DiaryEntry } from "./diary-entries";
import { isYearSeason, picksFor, yearInWine, yearOnShow } from "./year-in-wine";

const wine = (id: string, tasted_on: string, rating: number | null, country = "Italy", grapes = ["Nebbiolo"]) =>
  ({
    id,
    tasted_on,
    rating,
    display_photo: "photo",
    vintage_row: { id, wine: { country, grapes } },
  }) as unknown as DiaryEntry;

test("January still looks back", () => {
  expect(yearOnShow(new Date(2026, 11, 30))).toBe(2026);
  expect(yearOnShow(new Date(2027, 0, 5))).toBe(2026);
  expect(yearOnShow(new Date(2027, 1, 1))).toBe(2027);
  expect([10, 11, 0, 1].map((m) => isYearSeason(new Date(2026, m, 10)))).toEqual([false, true, true, false]);
});

test("counts each wine of the year once and puts the best liked first", () => {
  const year = yearInWine(
    [wine("a", "2026-12-01", 4), wine("b", "2026-11-01", 5), wine("c", "2026-10-01", 4), wine("a", "2026-09-01", 2), wine("d", "2025-12-31", 5)],
    2026,
  );
  expect(year?.wines).toBe(3);
  expect(year?.pictures.map((e) => e.id)).toEqual(["b", "a", "c"]);
  expect([year?.country, year?.grape]).toEqual(["Italy", "Nebbiolo"]);
});

test("a wine had twice counts as the time it was liked most", () => {
  const again = { ...wine("a", "2026-12-20", null) };
  const year = yearInWine([again, wine("a", "2026-03-01", 5), wine("b", "2026-02-01", 4), wine("c", "2026-01-01", 4)], 2026);
  expect(year?.wines).toBe(3);
  expect(year?.pictures.map((e) => e.rating)).toEqual([5, 4, 4]);
});

test("nothing to show with too few wines, and no low rated ones on the card", () => {
  expect(yearInWine([wine("a", "2026-12-01", 5), wine("b", "2026-11-01", 5)], 2026)).toBe(null);
  expect(yearInWine([wine("a", "2026-12-01", 1), wine("b", "2026-11-01", 2), wine("c", "2026-10-01", 5)], 2026)).toBe(null);
  expect(yearInWine([wine("a", "2026-12-01", null), wine("b", "2026-11-01", 3), wine("c", "2026-10-01", 5)], 2026)?.pictures.length).toBe(3);
});

test("each turn brings other wines and then starts over", () => {
  const all = Array.from({ length: 8 }, (_, i) => wine(String(i), "2026-05-01", 5));
  expect(picksFor(all, 0).map((e) => e.id).join("")).toBe("012345");
  expect(picksFor(all, 1).map((e) => e.id).join("")).toBe("670123");
  expect(picksFor(all.slice(0, 4), 3).length).toBe(4);
});
