/**
 * entries.label_photo: the path of the label cut out of the wine's photo. Its
 * size is in the name, so the page keeps the right space before it loads.
 * With "off:" in front, the person prefers their photo and the label is kept.
 */
const OFF = "off:";

export const labelFileName = (id: string, width: number, height: number) => `label-${id}-${width}x${height}.jpg`;

export const shownLabel = (ref: string) => (ref.startsWith(OFF) ? ref.slice(OFF.length) : ref);
export const hiddenLabel = (ref: string) => OFF + shownLabel(ref);

export function readLabel(ref: string | null | undefined): { path: string; ratio: number } | null {
  if (!ref || ref.startsWith(OFF)) return null;
  const size = /-([0-9]+)x([0-9]+)[.]jpg$/.exec(ref);
  return size ? { path: ref, ratio: Number(size[1]) / Number(size[2]) } : null;
}
