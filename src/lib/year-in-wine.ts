import type { DiaryEntry } from "@/lib/diary-entries";
import { tasteFromRatings } from "@/lib/taste-from-ratings";

/** Pictures on the card, and the fewest that still fill it. */
export const MOST = 6;
const FEWEST = 3;
/** Fewer wines than this from one country say nothing about a year. */
const MIN_FROM = 3;

/** In January people still look back at the year that just ended. */
export const yearOnShow = (now: Date) => (now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());
export const isYearSeason = (now: Date) => now.getMonth() === 11 || now.getMonth() === 0;

export type YearInWine = {
  year: number;
  wines: number;
  /** the country most of them came from, and the grape rated best */
  country: string | null;
  grape: string | null;
  /** every wine that could be on the card, the best liked first */
  pictures: DiaryEntry[];
};

/** One year of the diary, or null when there is too little to show. Expects entries newest first. */
export function yearInWine(entries: DiaryEntry[], year: number): YearInWine | null {
  const ofYear = entries.filter((e) => e.tasted_on.startsWith(`${year}-`));
  // Had more than once: the time they liked it most stands for it, as long as it has a picture.
  const best = new Map<string, DiaryEntry>();
  const worth = (e: DiaryEntry) => (e.display_label || e.display_photo ? 10 : 0) + (e.rating ?? 0);
  for (const e of ofYear) {
    const key = e.vintage_row?.id ?? e.id;
    const kept = best.get(key);
    if (!kept || worth(e) > worth(kept)) best.set(key, e);
  }
  const wines = [...best.values()];
  // The ones they liked. Someone who rates low, or not at all, still gets a card.
  const shown = wines.filter((e) => e.display_label || e.display_photo);
  const liked = shown.filter((e) => (e.rating ?? 0) >= 4);
  const pool = liked.length >= FEWEST ? liked : shown.filter((e) => e.rating !== 1 && e.rating !== 2);
  if (pool.length < FEWEST) return null;
  const pictures = [...pool].sort(
    (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || Number(!!b.display_label) - Number(!!a.display_label),
  );

  const from = new Map<string, number>();
  for (const e of wines) {
    const country = e.vintage_row?.wine?.country?.trim();
    if (country) from.set(country, (from.get(country) ?? 0) + 1);
  }
  const most = [...from].sort((a, b) => b[1] - a[1])[0];
  const grape = tasteFromRatings(ofYear).grapes[0];
  return {
    year,
    wines: wines.length,
    country: most && most[1] >= MIN_FROM ? most[0] : null,
    grape: grape && grape.average >= 3.5 ? grape.name : null,
    pictures,
  };
}

/** The wines for one card. Each further turn brings the next ones, and starts over at the end. */
export function picksFor(pictures: DiaryEntry[], turn: number): DiaryEntry[] {
  if (pictures.length <= MOST) return pictures;
  const start = (turn * MOST) % pictures.length;
  return Array.from({ length: MOST }, (_, i) => pictures[(start + i) % pictures.length]);
}
