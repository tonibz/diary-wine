// @ts-expect-error Bun provides this test module at runtime without installed type declarations.
import { describe, expect, test } from "bun:test";
import { guessedFields, isDoubtful, isTypedByOther, isUsable } from "./label-doubt";

const read = {
  name: "Sainte Magdeleine",
  producer: "Famille Sack-Zafiropulo",
  appellation: "Côtes de Provence",
  classification: null,
  region: "Provence",
  country: "France",
  vintage: 2018,
  wine_type: "rose",
  grapes: [] as string[],
  alcohol_percent: null,
  confidence: 0.45,
  inferred_fields: ["region", "country", "wine_type"],
};

describe("a reading the model doubts", () => {
  test("is usable, and every value it gave is a guess", () => {
    expect(isUsable(read)).toBe(true);
    expect(isDoubtful(read)).toBe(true);
    expect(guessedFields(read)).toEqual(["name", "producer", "appellation", "region", "country", "vintage", "wine_type"]);
  });
  test("only a truly hard photo counts as doubtful", () => {
    expect(isDoubtful({ confidence: 0.5 })).toBe(true);
    expect(isDoubtful({ confidence: 0.55 })).toBe(false);
  });
  test("a sure one only keeps what was worked out", () => {
    expect(guessedFields({ ...read, confidence: 0.6 })).toEqual(["region", "country", "wine_type"]);
  });
  test("without a name or a producer there is nothing to show", () => {
    expect(isUsable({ ...read, name: null, producer: null })).toBe(false);
  });
  test("a missing confidence counts as doubt", () => {
    expect(isDoubtful({ confidence: undefined as unknown as number })).toBe(true);
  });
});

describe("details on a shared wine", () => {
  const wine = { created_by: "ana", field_sources: { grapes: "user", appellation: "label", region: "inferred", vintage: "user" } as const };
  test("typed by somebody else is marked, typed by me is not", () => {
    expect(isTypedByOther(wine, "grapes", "toni")).toBe(true);
    expect(isTypedByOther(wine, "grapes", "ana")).toBe(false);
  });
  test("read off a label or worked out is not marked", () => {
    expect(isTypedByOther(wine, "appellation", "toni")).toBe(false);
    expect(isTypedByOther(wine, "region", "toni")).toBe(false);
  });
  test("the year is mine, and nobody signed in flags nothing extra", () => {
    expect(isTypedByOther(wine, "vintage", "toni")).toBe(false);
    expect(isTypedByOther(wine, "grapes", null)).toBe(false);
  });
});
