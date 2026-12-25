import { test, expect } from "bun:test";
import { grapeKeyInText, wholeWordInText } from "./grape-match";

test("whole words only", () => {
  expect(wholeWordInText("port", "quinta do vale portugal douro")).toBe(false);
  expect(wholeWordInText("rioja", "vina ardanza rioja alta 2016")).toBe(true);
  expect(wholeWordInText("rioja alta", "vina ardanza rioja alta 2016")).toBe(true);
  expect(grapeKeyInText("merlot", "chateau x merlots 2019")).toBe(false);
  expect(grapeKeyInText("merlot", "chateau x merlot 2019")).toBe(true);
});

test("sauvignon is not found inside cabernet sauvignon", () => {
  expect(grapeKeyInText("sauvignon", "napa valley cabernet sauvignon 2019")).toBe(false);
  expect(grapeKeyInText("sauvignon blanc", "napa valley cabernet sauvignon 2019")).toBe(false);
  expect(grapeKeyInText("cabernet sauvignon", "napa valley cabernet sauvignon 2019")).toBe(true);
});

test("pinot is not found inside pinot noir, nor cabernet inside cabernet franc", () => {
  expect(grapeKeyInText("pinot", "bourgogne pinot noir 2021")).toBe(false);
  expect(grapeKeyInText("pinot noir", "bourgogne pinot noir 2021")).toBe(true);
  expect(grapeKeyInText("cabernet", "chinon cabernet franc 2020")).toBe(false);
  expect(grapeKeyInText("cabernet franc", "chinon cabernet franc 2020")).toBe(true);
});

test("a longer grape listed on the item blocks the shorter one, even abbreviated in the text", () => {
  expect(grapeKeyInText("sauvignon", "estate cab. sauvignon reserve", ["Cabernet Sauvignon"])).toBe(false);
  expect(grapeKeyInText("cabernet", "estate cabernet reserve", ["Cabernet Franc"])).toBe(false);
});

test("a longer grape from the diary blocks the shorter one too", () => {
  expect(grapeKeyInText("verdejo", "rueda verdejo negro 2022", [], ["verdejo", "verdejo negro"])).toBe(false);
  expect(grapeKeyInText("verdejo negro", "rueda verdejo negro 2022", [], ["verdejo", "verdejo negro"])).toBe(true);
});

test("sauvignon and sauvignon blanc are the same grape", () => {
  expect(grapeKeyInText("sauvignon", "sancerre sauvignon blanc 2022")).toBe(true);
  expect(grapeKeyInText("sauvignon blanc", "touraine sauvignon 2022")).toBe(true);
  expect(grapeKeyInText("sauvignon", "touraine", ["Sauvignon Blanc"])).toBe(false); // not printed
  expect(grapeKeyInText("sauvignon", "graves sauvignon gris 2022")).toBe(false);
});

test("a line that really contains both grapes matches both", () => {
  const line = "bordeaux blanc sauvignon blanc and a dash of cabernet sauvignon";
  expect(grapeKeyInText("sauvignon", line)).toBe(true);
  expect(grapeKeyInText("sauvignon blanc", line)).toBe(true);
  expect(grapeKeyInText("cabernet sauvignon", line)).toBe(true);
  const listed = ["Sauvignon Blanc", "Cabernet Sauvignon"];
  expect(grapeKeyInText("sauvignon", line, listed)).toBe(true);
  expect(grapeKeyInText("cabernet sauvignon", line, listed)).toBe(true);
  expect(grapeKeyInText("pinot", "pinot noir and pinot")).toBe(true);
});
