import { test, expect, mock } from "bun:test";

mock.module("@/integrations/supabase/client", () => ({ supabase: {} }));
mock.module("@/lib/sentry-browser", () => ({ captureClientError: () => {} }));
const { buildTasteProfile, scoreItem } = await import("./menu-recommend");

const wine = (i, fields) => ({
  entryId: `e${i}`,
  wineId: `w${i}`,
  producer: null,
  wine_type: "red",
  rating: null,
  notes: null,
  tasted_on: "2026-01-01",
  ...fields,
});

const diary = [
  ...Array.from({ length: 10 }, (_, i) =>
    wine(i, { name: `Rioja Reserva ${i}`, appellation: "Rioja", region: "La Rioja", country: "Spain", grapes: ["Tempranillo"], rating: 5 }),
  ),
  ...Array.from({ length: 10 }, (_, i) =>
    wine(10 + i, { name: `Chianti ${i}`, appellation: "Chianti Classico", region: "Tuscany", country: "Italy", grapes: ["Sangiovese"], rating: 1 }),
  ),
  wine(20, { name: "Morgon", appellation: "Morgon", region: "Beaujolais", country: "France", grapes: ["Gamay"], rating: 3 }),
];

const line = (id, fields) => ({
  id,
  menu_scan_id: "scan",
  raw_text: null,
  parsed_name: null,
  parsed_producer: null,
  parsed_vintage: null,
  price: 50,
  currency: "EUR",
  glass_price: null,
  prices: null,
  rejected: false,
  by_the_glass: false,
  section_heading: null,
  page_heading: null,
  serving_basis: "bottle",
  attributes: null,
  wine_type: "red",
  grapes: [],
  item_confidence: 1,
  truncated: false,
  matched_wine_id: null,
  match_score: null,
  position: 0,
  ...fields,
});

test("a well-rated kind of wine is suggested with a reason, a badly rated one is not", () => {
  const profile = buildTasteProfile(diary);
  expect(profile.ratedCount).toBe(21);

  const rioja = scoreItem(
    line("a", { parsed_name: "Viña Ardanza Reserva", raw_text: "Viña Ardanza Reserva, Rioja 2016", grapes: ["Tempranillo"] }),
    profile,
    undefined,
  );
  const chianti = scoreItem(
    line("b", { parsed_name: "Fontodi", raw_text: "Fontodi, Chianti Classico 2020", grapes: ["Sangiovese"] }),
    profile,
    undefined,
  );

  expect(typeof rioja.reason).toBe("string");
  expect(rioja.reason.length).toBeGreaterThan(0);
  expect(rioja.score).toBeGreaterThan(chianti.score);
  expect(chianti.reason).toBeNull();
});
