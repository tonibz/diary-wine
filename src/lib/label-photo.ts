import { supabase } from "@/integrations/supabase/client";
import { cutLabel } from "@/lib/label-cutter";
import type { LabelOutline } from "@/lib/label-outline";
import { labelFileName } from "@/lib/label-ref";
import { OPENCV_URL } from "@/lib/label-similarity";
import { captureClientError } from "@/lib/sentry-browser";
import { toError } from "@/lib/to-error";
import { isStoragePath } from "@/lib/wine-photo";

/** Set on 60 of the founder's photos: below either, the photo looks better than the cut. */
const GOOD_CUT = 4.7;
const SHARP_ENOUGH = 0.32;
const MAX_SIDE = 1100;
/** Loading the image library included. A slow phone just keeps the photo. */
const TIME_LIMIT = 60_000;

type Cut = { score: number; sharp: number; width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  return { canvas, ctx };
}

async function pixels(photo: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(photo, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const { canvas, ctx } = canvasOf(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
}

/** In a Worker, so the page never stops while the edges are found. */
function runCutter(photo: ImageData, outline: LabelOutline): Promise<Cut | null> {
  const source = `importScripts(${JSON.stringify(OPENCV_URL)});
const cut = ${cutLabel.toString()};
onmessage = async ({ data }) => {
  try {
    for (let i = 0; i < 400 && !(self.cv && self.cv.Mat); i++) await new Promise((r) => setTimeout(r, 100));
    if (!(self.cv && self.cv.Mat)) throw new Error("OpenCV load timeout");
    postMessage({ cut: cut(self.cv, data.photo, data.points) });
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : "The label cutter failed" });
  }
};`;
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<Cut | null>((resolve, reject) => {
    // Out of time is not a fault: the photo stays.
    timer = setTimeout(() => resolve(null), TIME_LIMIT);
    worker.onerror = () => reject(new Error("Label cutter worker failed"));
    worker.onmessage = (event: MessageEvent<{ cut?: Cut; error?: string }>) =>
      event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.cut ?? null);
    worker.postMessage({ photo, points: outline.points }, [photo.data.buffer]);
  }).finally(() => {
    clearTimeout(timer);
    worker.terminate();
    URL.revokeObjectURL(url);
  });
}

/** The label on its own, or null when the cut isn't clearly good. */
export async function cutLabelFrom(photo: Blob, outline: LabelOutline): Promise<{ blob: Blob; width: number; height: number } | null> {
  const cut = await runCutter(await pixels(photo), outline);
  if (!cut?.data || cut.score < GOOD_CUT || cut.sharp < SHARP_ENOUGH) return null;
  const { canvas, ctx } = canvasOf(cut.width, cut.height);
  ctx.putImageData(new ImageData(cut.data, cut.width, cut.height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  return blob && { blob, width: cut.width, height: cut.height };
}

async function paste(entryId: string, photoPath: string, outline: LabelOutline): Promise<void> {
  const { data: photo, error: readError } = await supabase.storage.from("wine-photos").download(photoPath);
  if (readError) throw readError;
  const label = await cutLabelFrom(photo, outline);
  if (!label) return;
  // Next to the photo, in its owner's folder.
  const folder = photoPath.slice(0, photoPath.lastIndexOf("/"));
  const path = `${folder}/${labelFileName(crypto.randomUUID(), label.width, label.height)}`;
  const up = await supabase.storage.from("wine-photos").upload(path, label.blob, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  const { error } = await supabase.from("entries").update({ label_photo: path }).eq("id", entryId);
  if (error) throw error;
}

let queue: Promise<void> = Promise.resolve();

/**
 * After a wine is saved: cuts its label out in the background, one at a time.
 * Nothing waits for it and nothing is said if it fails; the photo is still there.
 */
export function pasteLabelLater(entryId: string, photoPath: string | null, outline: LabelOutline | null | undefined): void {
  if (typeof window === "undefined" || typeof Worker === "undefined") return;
  if (!outline || !isStoragePath(photoPath)) return;
  queue = queue
    .then(() => paste(entryId, photoPath, outline))
    .catch((e) => captureClientError(toError(e), { area: "label-cut" }));
}
