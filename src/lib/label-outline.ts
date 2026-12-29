/** Where the label sits in the photo: points round its edge, as fractions of the photo. */
export type LabelOutline = { points: Array<[number, number]> };

/**
 * Width and height from a JPEG's own header. The label reader answers in
 * pixels, so it has to be told the size of the photo it is looking at.
 */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      const height = bytes[i + 5] * 256 + bytes[i + 6];
      const width = bytes[i + 7] * 256 + bytes[i + 8];
      return width && height ? { width, height } : null;
    }
    i += 2 + bytes[i + 2] * 256 + bytes[i + 3];
  }
  return null;
}

/** The model's outline as fractions; null when it gave none or it makes no sense. */
export function readOutline(value: unknown, size: { width: number; height: number } | null): LabelOutline | null {
  const raw = (value as { points?: unknown } | null | undefined)?.points;
  if (!size || !Array.isArray(raw) || raw.length < 4 || raw.length > 12) return null;
  const points: Array<[number, number]> = [];
  for (const p of raw) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    const x = Number(p[0]) / size.width;
    const y = Number(p[1]) / size.height;
    // A little over the edge is a label that runs out of the photo; far over is a mistake.
    if (x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return null;
    points.push([Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]);
  }
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const wide = Math.max(...xs) - Math.min(...xs);
  const tall = Math.max(...ys) - Math.min(...ys);
  return wide >= 0.1 && tall >= 0.05 ? { points } : null;
}

export const OUTLINE_PROMPT = `Also return one more field, label_outline, which describes where the main label sits in the first photograph. Its size in pixels is given at the end, and coordinates are absolute pixels with the origin at the top left.
- label_outline: an object with
  - points: six [x, y] points on the edge of the label's paper, in this order: top left corner, middle of the top edge, top right corner, bottom right corner, middle of the bottom edge, bottom left corner. The bottle is round, so the top and bottom edges are usually curved: put the two middle points on the curve itself. "Top" is the top of the label as you read it, even if the bottle is tilted.
  - shape: "rectangle" when the paper has four corners, otherwise "other" (an oval, a shield, a torn edge, or print straight on the glass)
  - cut_off: true if any part of the label runs out of the photograph or is hidden behind something
Follow the edge of the paper, not a printed border inside it. If the label is made of separate pieces, use the main one with the name. If there is no paper label, return null.
label_outline is not part of inferred_fields.`;
