// @ts-expect-error Bun provides this test module at runtime without installed type declarations.
import { expect, test } from "bun:test";
import { moodOf, pickForMood } from "./wine-mood";

const mood = (wine_type: string | null, grapes: string[], text = "") => moodOf({ wine_type, grapes, text });

test("the grape says how a wine usually drinks", () => {
  expect(mood("red", ["Pinot Noir"])).toBe("lightRed");
  expect(mood("red", ["Garnacha", "Cariñena"])).toBe("boldRed");
  expect(mood("white", ["Albariño"])).toBe("crispWhite");
  expect(mood("white", ["Chardonnay"], "Meursault")).toBe("richWhite");
});

test("some places win over the grape", () => {
  expect(mood("white", ["Chardonnay"], "Chablis, Louis Michel 2022")).toBe("crispWhite");
  expect(mood("red", ["Corvina"], "Amarone della Valpolicella")).toBe("boldRed");
});

test("a place is enough when no grape is printed", () => {
  expect(mood("red", [], "2024 Mercurey Château de Chamirey")).toBe("lightRed");
  expect(mood("white", [], "Rioja Blanco Muga")).toBe("richWhite");
});

test("says nothing when it doesn't know", () => {
  expect(mood("red", [], "House red")).toBe(null);
  expect(mood(null, ["Pinot Noir"])).toBe(null);
});

test("picks a fair price and different grapes first", () => {
  const wines = [
    { name: "a", price: 40, grape: "gamay" },
    { name: "b", price: 60, grape: "pinot noir" },
    { name: "c", price: 62, grape: "pinot noir" },
    { name: "d", price: 70, grape: "mencia" },
    { name: "e", price: 300, grape: "pinot noir" },
    { name: "f", price: null, grape: "trousseau" },
  ];
  expect(pickForMood(wines, (w) => w, 3).map((w) => w.name)).toEqual(["b", "d", "a"]);
});
