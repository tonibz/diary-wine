import { test, expect } from "bun:test";
import { LANDING_GATE_SCRIPT, LANDING_WAIT_ATTR, shouldHoldLanding } from "./landing-gate";
import { validateAuthSearch } from "./auth-search";

const SESSION = "sb-abcdefgh-auth-token";

const cases = [
  ["signed-out visitor, clean URL", { hash: "", search: "", storageKeys: ["wine-diary-language"] }, false],
  ["stored session", { hash: "", search: "", storageKeys: [SESSION] }, true],
  ["OAuth tokens in the hash", { hash: "#access_token=x&refresh_token=y", search: "", storageKeys: [] }, true],
  ["auth error in the hash", { hash: "#error=access_denied&error_description=z", search: "", storageKeys: [] }, true],
  ["code in the query", { hash: "", search: "?code=abc", storageKeys: [] }, true],
  ["unrelated query and hash", { hash: "#top", search: "?utm_source=x&barcode=1", storageKeys: [] }, false],
];

function runInlineScript({ hash, search, storageKeys }) {
  const attrs = {};
  const document = { documentElement: { setAttribute: (k, v) => (attrs[k] = v) } };
  const localStorage = { length: storageKeys.length, key: (i) => storageKeys[i] ?? null };
  new Function("location", "localStorage", "document", LANDING_GATE_SCRIPT)({ hash, search }, localStorage, document);
  return LANDING_WAIT_ATTR in attrs;
}

for (const [name, input, expected] of cases) {
  test(`landing is ${expected ? "held" : "shown"}: ${name}`, () => {
    expect(shouldHoldLanding(input)).toBe(expected);
    expect(runInlineScript(input)).toBe(expected);
  });
}

test("inline script shows the landing when storage throws", () => {
  const attrs = {};
  const document = { documentElement: { setAttribute: (k, v) => (attrs[k] = v) } };
  const localStorage = { get length() { throw new Error("blocked"); } };
  new Function("location", "localStorage", "document", LANDING_GATE_SCRIPT)({ hash: "", search: "" }, localStorage, document);
  expect(attrs).toEqual({});
});

test("/auth accepts mode and next, and drops anything else", () => {
  expect(validateAuthSearch({})).toEqual({});
  expect(validateAuthSearch({ mode: "signup" })).toEqual({ mode: "signup" });
  expect(validateAuthSearch({ mode: "signin", next: "/diary" })).toEqual({ mode: "signin", next: "/diary" });
  expect(validateAuthSearch({ mode: "admin", next: "//evil.example" })).toEqual({});
  expect(validateAuthSearch({ next: "https://evil.example" })).toEqual({});
});
