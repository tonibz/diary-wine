import { BOWL, LINES } from "@/components/StarRating";
import { tilt, type DiaryEntry } from "@/lib/diary-entries";

const WIDTH = 1080;
const HEIGHT = 1920;
const INK = "#211a1b";
const WINE = "#6b1529";
const PAPER = "#faf7f0";
const GAP = 24;
const HAND = '"Nothing You Could Do"';
const TEXT = '"Familjen Grotesk"';

/** The pictures sit in this band, between the title and the lines below. */
const TOP = 500;
const BOTTOM = 1470;

async function picture(src: string): Promise<ImageBitmap | null> {
  // The copy the page kept for showing may not be one it is allowed to draw with: then ask for a fresh one.
  for (const cache of ["default", "reload"] as const) {
    try {
      const res = await fetch(src, { cache });
      if (res.ok) return await createImageBitmap(await res.blob());
    } catch {
      /* the next way, or no picture */
    }
  }
  return null;
}

async function paper(): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.src = "/ink/paper.svg";
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

/** Shrinks the writing until it fits. */
function write(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, font: string, weight = 400) {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${font}`;
    px -= 2;
  } while (px > 24 && ctx.measureText(text).width > WIDTH - x - 70);
  ctx.fillText(text, x, y);
}

/** One picture stuck on the page: a cut-out label in its own shape, a photo with a white border. */
function stick(ctx: CanvasRenderingContext2D, img: ImageBitmap, entry: DiaryEntry, x: number, y: number, w: number, h: number) {
  const label = !!entry.display_label;
  const scale = Math.min(w / img.width, h / img.height);
  const bw = label ? img.width * scale : w;
  const bh = label ? img.height * scale : Math.min(h, w * 1.25);
  const edge = label ? 0 : 12;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((tilt(entry.id) * 1.4 * Math.PI) / 180);
  ctx.shadowColor = "rgba(33, 26, 27, 0.28)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
  ctx.shadowColor = "transparent";
  const iw = bw - edge * 2;
  const ih = bh - edge * 2;
  const fill = Math.max(iw / img.width, ih / img.height);
  const sw = iw / fill;
  const sh = ih / fill;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, -iw / 2, -ih / 2, iw, ih);
  ctx.restore();
}

/** Where each picture goes: two rows that don't line up, like the diary's own pages. */
function places(count: number): Array<[number, number, number, number]> {
  const rows = count <= 3 ? [count] : [Math.ceil(count / 2), Math.floor(count / 2)];
  const height = (BOTTOM - TOP) / rows.length;
  return rows.flatMap((n, r) => {
    const w = Math.min((WIDTH - 104 - (n - 1) * GAP) / n, 440);
    const left = (WIDTH - n * w - (n - 1) * GAP) / 2;
    return Array.from({ length: n }, (_, i): [number, number, number, number] => [
      left + i * (w + GAP),
      TOP + r * height + ((i + r) % 2 ? 30 : 0),
      w,
      height - 50,
    ]);
  });
}

/** An empty page in the shape of a phone story, with the pictures and the handwriting ready to use. */
async function page(sources: Array<string | null>, writing: string) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  const [texture, images] = await Promise.all([
    paper(),
    Promise.all(sources.map((src) => (src ? picture(src) : null))),
    document.fonts.load(`100px ${HAND}`, writing),
    document.fonts.load(`600 40px ${TEXT}`),
  ]);

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (texture) {
    const pattern = ctx.createPattern(texture, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  }
  return { ctx, images };
}

/** Signs the page and turns it into a file. */
function finish(ctx: CanvasRenderingContext2D): Promise<Blob> {
  ctx.fillStyle = WINE;
  write(ctx, "diary.wine", 84, 1838, 40, TEXT, 600);
  return new Promise<Blob>((resolve, reject) =>
    ctx.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The card could not be made"))), "image/jpeg", 0.92),
  );
}

const sourceOf = (e: DiaryEntry) => e.display_label?.src ?? e.display_photo;

/** One wine: its picture, its name and the glasses it got. */
export async function drawWineCard(entry: DiaryEntry, name: string, sub: string): Promise<Blob> {
  const { ctx, images } = await page([sourceOf(entry)], name);
  const img = images[0];
  if (img) {
    stick(ctx, img, entry, 190, 170, 700, 960);
    img.close();
  }

  // As big as it can be in two lines.
  const width = WIDTH - 168;
  let size = 124;
  let lines: string[] = [];
  do {
    size -= 6;
    ctx.font = `400 ${size}px ${HAND}`;
    lines = [];
    for (const word of name.split(" ")) {
      const longer = [lines.at(-1), word].filter(Boolean).join(" ");
      if (lines.length && ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
  } while (size > 52 && (lines.length > 2 || lines.some((line) => ctx.measureText(line).width > width)));
  ctx.fillStyle = WINE;
  let y = 1210 + size * 0.9;
  for (const line of lines.slice(0, 3)) {
    ctx.fillText(line, 84, y);
    y += size * 1.25;
  }
  y += 60 - size * 0.75;
  ctx.fillStyle = INK;
  if (sub) {
    write(ctx, sub, 84, y, 42, TEXT);
    y += 46;
  }
  if (entry.rating) {
    ctx.fillStyle = WINE;
    ctx.strokeStyle = WINE;
    ctx.lineWidth = 0.7;
    ctx.lineCap = "round";
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.translate(84 + i * 88, y);
      ctx.scale(5.6, 5.6);
      if (i < entry.rating) ctx.fill(new Path2D(BOWL));
      ctx.stroke(new Path2D(LINES));
      ctx.restore();
    }
  }
  return await finish(ctx);
}

/** The year: a handful of wines and what they add up to. */
export async function drawYearCard(card: { title: string[]; lines: string[]; wines: DiaryEntry[] }): Promise<Blob> {
  const { ctx, images } = await page(card.wines.map(sourceOf), card.title.join(""));

  ctx.save();
  ctx.translate(84, 268);
  ctx.rotate((-3 * Math.PI) / 180);
  ctx.fillStyle = WINE;
  ctx.strokeStyle = WINE;
  ctx.lineWidth = 2.5;
  ctx.font = `400 138px ${HAND}`;
  card.title.forEach((line, i) => {
    ctx.fillText(line, 0, i * 168);
    ctx.strokeText(line, 0, i * 168);
  });
  ctx.restore();

  const stuck = card.wines.flatMap((entry, i) => {
    const img = images[i];
    return img ? [{ entry, img }] : [];
  });
  if (!stuck.length) throw new Error("No picture could be loaded");
  places(stuck.length).forEach(([x, y, w, h], i) => stick(ctx, stuck[i].img, stuck[i].entry, x, y, w, h));
  stuck.forEach(({ img }) => img.close());

  ctx.fillStyle = INK;
  card.lines.forEach((line, i) => write(ctx, line, 84, 1572 + i * 76, 56, HAND));
  return await finish(ctx);
}
