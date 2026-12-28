// @ts-expect-error Bun provides this test module at runtime without installed type declarations.
import { expect, test } from "bun:test";
import { isPossibleYear } from "./wine-year";

const now = new Date("2026-12-28T12:00:00Z");

test("a year that lost a digit is stopped", () => {
  for (const bad of ["224", "20", "20244", "2028", "-2020", "2020.5", "abc"]) expect(isPossibleYear(bad, now)).toBe(false);
});

test("real years and no year are fine", () => {
  for (const good of ["2024", " 2018 ", 1945, "2027", "", null, undefined]) expect(isPossibleYear(good, now)).toBe(true);
});
