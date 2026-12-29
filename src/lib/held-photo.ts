/** A photo taken on one screen and read on the next: only a tap may open the camera. */
let held: File | null = null;

export function holdPhoto(file: File) {
  held = file;
}

/** Hands it over once. */
export function takeHeldPhoto(): File | null {
  const file = held;
  held = null;
  return file;
}
