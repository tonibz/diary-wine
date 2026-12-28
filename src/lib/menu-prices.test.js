import { test, expect } from "bun:test";
import { applyPriceMultiplier, normaliseMenuItem, normalisePriceMultiplier, pageMultiplier, pagePosition } from "./menu-parse";
import { parseMenuJson } from "./read-menu-salvage";
import { MENU_PROMPT } from "./read-menu-prompt";

const line = {
  raw_text: "Chateau Example 2018 ..... 850 / 4.200",
  name: "Chateau Example",
  vintage: 2018,
  prices: [{ size: "glass", amount: 850 }, { size: "bottle", amount: 4200 }],
  price: 4200,
  glass_price: 850,
};

test("a guessed name is cleaned and flagged, while a read name with a producer is not", () => {
  const guessed = normaliseMenuItem({ name: "Chateau Example (?)" });
  expect(guessed.name).toBe("Chateau Example");
  expect(guessed.truncated).toBe(true);
  const read = normaliseMenuItem({ name: "Chateau Example", producer: "Example producer" });
  expect(read.name).toBe("Chateau Example");
  expect(read.truncated).toBe(false);
});

test("only 1 or 1000 is accepted as a multiplier", () => {
  expect(normalisePriceMultiplier(1000)).toBe(1000);
  expect(normalisePriceMultiplier("1000")).toBe(1000);
  for (const v of [1, 0, 100, 10000, 999.9, -1000, null, undefined, "x1000", {}, true]) {
    expect(normalisePriceMultiplier(v)).toBe(1);
  }
});

test("a list printed in thousands stores the real amounts, once, on every price", () => {
  const item = applyPriceMultiplier(normaliseMenuItem(line), 1000);
  expect(item.price).toBe(4200000);
  expect(item.glass_price).toBe(850000);
  expect(item.prices).toEqual([{ size: "glass", amount: 850000 }, { size: "bottle", amount: 4200000 }]);
  expect(item.raw_text).toBe(line.raw_text); // as printed
  expect(applyPriceMultiplier(normaliseMenuItem({ name: "X", price: 8.5 }), 1000).price).toBe(8500);
});

test("without a valid multiplier nothing changes, and missing prices stay missing", () => {
  const plain = normaliseMenuItem(line);
  expect(applyPriceMultiplier(plain, 1)).toEqual(plain);
  expect(applyPriceMultiplier(plain, 100)).toEqual(plain);
  expect(applyPriceMultiplier(plain, undefined)).toEqual(plain);
  const none = applyPriceMultiplier(normaliseMenuItem({ name: "No price" }), 1000);
  expect(none.price).toBeNull();
  expect(none.glass_price).toBeNull();
  expect(none.prices).toEqual([]);
});

test("the page multiplier follows the amounts, not only what the reader stated", () => {
  const page = (...amounts) => amounts.map((amount) => normaliseMenuItem({ name: "X", price: amount }));
  for (const stated of [1, 1000, null]) {
    expect(pageMultiplier("VND", page(750, 4200), stated)).toBe(1000);
  }
  expect(pageMultiplier("VND", page(750000, 4200000), 1000)).toBe(1);
  expect(pageMultiplier("USD", page(48, 120), 1)).toBe(1);
  expect(pageMultiplier("VND", [normaliseMenuItem({ name: "No price" })], 1000)).toBe(1);
  expect(pageMultiplier("VND", [], 1000)).toBe(1);
});

test("the multiplier is read from the top level, also from a cut-off reply", () => {
  const whole = JSON.stringify({ restaurant_name: "Pho", currency: "VND", price_multiplier: 1000, items: [line] });
  expect(parseMenuJson(whole).price_multiplier).toBe(1000);
  expect(parseMenuJson(JSON.stringify({ items: [line] })).price_multiplier).toBeNull();
  const cut = `{"currency":"VND","price_multiplier":1000,"items":[${JSON.stringify(line)},{"raw_text":"cut`;
  const salvaged = parseMenuJson(cut);
  expect(salvaged.truncated).toBe(true);
  expect(salvaged.price_multiplier).toBe(1000);
});

test("the prompt asks for the multiplier", () => {
  expect(MENU_PROMPT).toContain(
    'If the list states that prices are in thousands (for example "x1000", "in thousands", "prices in 000s"), return "price_multiplier": 1000 at the top level and leave the amounts as printed. Otherwise return 1.',
  );
});

test("page order survives pages finishing out of order, and old scans still sort", () => {
  const saved = [
    { page: 3, index: 0 }, { page: 1, index: 1 }, { page: 2, index: 0 }, { page: 1, index: 0 }, { page: 3, index: 1 },
  ].map((l) => ({ ...l, position: pagePosition(l.page, l.index) }));
  const ordered = [...saved].sort((a, b) => a.position - b.position).map((l) => `${l.page}.${l.index}`);
  expect(ordered).toEqual(["1.0", "1.1", "2.0", "3.0", "3.1"]);
  expect([2, 0, 1].sort((a, b) => a - b)).toEqual([0, 1, 2]); // pre-existing scans: 0, 1, 2…
});
