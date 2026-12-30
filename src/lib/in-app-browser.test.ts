// @ts-expect-error Bun provides this test module at runtime without installed type declarations.
import { expect, test } from "bun:test";
import { inAppBrowser } from "./in-app-browser";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";

test("knows the browsers inside other apps", () => {
  expect(inAppBrowser(`${IPHONE} Mobile/23B85 Instagram 410.0.0.29.70 (iPhone17,1; iOS 26_1; en_US)`)).toBe("Instagram");
  expect(inAppBrowser(`${IPHONE} Mobile/23B85 [FBAN/FBIOS;FBAV/540.0.0.1;FBDV/iPhone17,1]`)).toBe("Facebook");
  expect(inAppBrowser(`${IPHONE} Mobile/23B85 musical_ly_40.1.0 BytedanceWebview/d8a21c6`)).toBe("TikTok");
});

test("leaves real browsers alone", () => {
  expect(inAppBrowser(`${IPHONE} Version/26.1 Mobile/15E148 Safari/604.1`)).toBe(null);
  expect(inAppBrowser(`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`)).toBe(null);
});
