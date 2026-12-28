import { test, expect } from "bun:test";
import { normaliseMenuItem } from "./menu-parse";
import { MENU_PROMPT } from "./read-menu-prompt";
import { RECOGNISE_PROMPT } from "./recognise.functions";

test("orange is a wine type, including under an orange-only heading", () => {
  expect(normaliseMenuItem({ name: "X", wine_type: "orange" }).wine_type).toBe("orange");
  expect(normaliseMenuItem({ name: "X", section_heading: "ORANGE" }).wine_type).toBe("orange");
  expect(normaliseMenuItem({ name: "X", section_heading: "ROSADO & ORANGE" }).wine_type).toBeNull();
  expect(normaliseMenuItem({ name: "X", wine_type: "rosado" }).wine_type).toBe("rose");
});

test("both model prompts offer orange after rose", () => {
  expect(MENU_PROMPT).toContain("rose, orange, sparkling");
  expect(RECOGNISE_PROMPT).toContain("rose, orange, sparkling");
});
