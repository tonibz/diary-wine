// @ts-expect-error Bun provides this test module at runtime without installed type declarations.
import { expect, test } from "bun:test";
import { jpegSize, readOutline } from "./label-outline";
import { hiddenLabel, labelFileName, readLabel, shownLabel } from "./label-ref";

const jpeg = (width: number, height: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 0]);

test("reads a photo's size from its header", () => {
  expect(jpegSize(jpeg(1200, 1600))).toEqual({ width: 1200, height: 1600 });
  expect(jpegSize(new Uint8Array([1, 2, 3, 4]))).toBe(null);
  expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(null);
});

const size = { width: 1000, height: 2000 };
const box = [[200, 500], [500, 480], [800, 500], [800, 1500], [500, 1520], [200, 1500]];

test("turns the outline into fractions of the photo", () => {
  expect(readOutline({ points: box }, size)?.points[0]).toEqual([0.2, 0.25]);
  expect(readOutline({ points: [[-20, 500], ...box.slice(1)] }, size)?.points[0]).toEqual([0, 0.25]);
});

test("drops an outline that makes no sense", () => {
  expect(readOutline(null, size)).toBe(null);
  expect(readOutline({ points: box }, null)).toBe(null);
  expect(readOutline({ points: box.slice(0, 3) }, size)).toBe(null);
  expect(readOutline({ points: [["a", 1], ...box.slice(1)] }, size)).toBe(null);
  expect(readOutline({ points: [[5000, 500], ...box.slice(1)] }, size)).toBe(null);
  expect(readOutline({ points: box.map(() => [300, 300]) }, size)).toBe(null);
});

test("a label can be put away and brought back", () => {
  const ref = "user/" + labelFileName("abc", 420, 525);
  expect(readLabel(ref)).toEqual({ path: ref, ratio: 0.8 });
  const away = hiddenLabel(ref);
  expect(readLabel(away)).toBe(null);
  expect(hiddenLabel(away)).toBe(away);
  expect(shownLabel(away)).toBe(ref);
  expect(readLabel(null)).toBe(null);
});
