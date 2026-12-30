import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { countryName } from "@/lib/country-name";
import type { FieldSources } from "@/lib/field-provenance";
import { formatMonth } from "@/lib/format";
import { readLabel } from "@/lib/label-ref";
import { useAsyncData } from "@/lib/use-async-data";
import { recomputeTasteProfileSafely } from "@/lib/taste-profile";
import { getSignedPhotoUrls } from "@/lib/wine-photo";
import { wineTypeLabel } from "@/lib/wine-type";
import type { TFunction } from "i18next";

export type DiaryEntry = {
  id: string;
  created_at: string;
  photo_url: string | null;
  label_photo: string | null;
  rating: number | null;
  tasted_on: string;
  place: string | null;
  company: string | null;
  notes: string | null;
  price_paid: number | null;
  price_currency: string | null;
  vintage_row: {
    id: string;
    vintage: number | null;
    wine: {
      id: string;
      name: string;
      producer: string | null;
      appellation: string | null;
      region: string | null;
      country: string | null;
      wine_type: string | null;
      grapes: string[] | null;
      field_sources: FieldSources | null;
      created_by: string | null;
    } | null;
  } | null;
  display_photo: string | null;
  /** The label cut out of the photo, shown in its place on the diary's pages. */
  display_label?: PastedLabel | null;
};

export type PastedLabel = { src: string; ratio: number };

const pastedLabel = (ref: string | null, src: string | null): PastedLabel | null => {
  const label = readLabel(ref);
  return label && src ? { src, ratio: label.ratio } : null;
};

const descending = (a: string, b: string) => (a === b ? 0 : a < b ? 1 : -1);

const COLUMNS =
  "id, created_at, photo_url, label_photo, rating, tasted_on, place, company, notes, price_paid, price_currency, vintage_row:wine_vintages(id, vintage, wine:wines(id, name, producer, appellation, region, country, wine_type, grapes, field_sources, created_by))";

const newestFirst = (a: DiaryEntry, b: DiaryEntry) =>
  descending(a.tasted_on, b.tasted_on) || descending(a.created_at, b.created_at);

/** Every tasting, newest first. Wishlist items (status 'interested') never appear. */
async function loadDiary(): Promise<DiaryEntry[]> {
  const { data, error } = await supabase
    .from("entries")
    .select(COLUMNS)
    .eq("status", "tasted")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as unknown as DiaryEntry[];
  // Only the diarist's own photo: catalogue labels may belong to someone else.
  const signed = await getSignedPhotoUrls([
    ...rows.map((e) => e.photo_url),
    ...rows.map((e) => readLabel(e.label_photo)?.path),
  ]);
  rows.forEach((e, i) => {
    e.display_photo = signed[i];
    e.display_label = pastedLabel(e.label_photo, signed[rows.length + i]);
  });
  return rows.sort(newestFirst);
}

/** Last list read, so moving between diary, search and a wine paints at once. */
let last: { userId: string; entries: DiaryEntry[] } | null = null;

/** After an edit: the changed wine is read again, so its page never shows the old text first. */
export async function refreshInDiary(id: string): Promise<void> {
  const before = last;
  if (!before) return;
  const { data } = await supabase.from("entries").select(COLUMNS).eq("id", id).maybeSingle();
  if (!data) return;
  const row = data as unknown as DiaryEntry;
  const old = before.entries.find((e) => e.id === id);
  row.display_photo = old?.display_photo ?? null;
  const [label] = await getSignedPhotoUrls([readLabel(row.label_photo)?.path]);
  row.display_label = pastedLabel(row.label_photo, label);
  last = { ...before, entries: [...before.entries.filter((e) => e.id !== id), row].sort(newestFirst) };
}

export function dropFromDiary(id: string): void {
  if (last) last = { ...last, entries: last.entries.filter((e) => e.id !== id) };
}

export type LooseWine = DiaryEntry & {
  status: "tasted" | "interested";
};

/** One wine on its own, for those still to try. */
export async function loadWine(id: string): Promise<LooseWine> {
  const { data, error } = await supabase
    .from("entries")
    .select(`${COLUMNS}, status`)
    .eq("id", id)
    .single();
  if (error) throw error;
  const row = data as unknown as LooseWine;
  const [photo, label] = await getSignedPhotoUrls([row.photo_url, readLabel(row.label_photo)?.path]);
  row.display_photo = photo;
  row.display_label = pastedLabel(row.label_photo, label);
  return row;
}

export function useDiary() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const { data, error, loading, reload } = useAsyncData(
    "/diary",
    async () => {
      const entries = await loadDiary();
      last = { userId, entries };
      return entries;
    },
    [userId],
  );
  const entries = data ?? (!error && last?.userId === userId ? last.entries : null);
  return { entries, error, loading, reload };
}

/** Saves a rating given on the wine's page, and keeps the list already read in step. */
export async function saveRating(entry: DiaryEntry, rating: number, userId: string): Promise<void> {
  const { error } = await supabase.from("entries").update({ rating: rating || null }).eq("id", entry.id);
  if (error) throw error;
  entry.rating = rating || null;
  recomputeTasteProfileSafely(userId, "/entry/$id");
}

export function foldSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Everything a wine can be found by: what it is, and when, where and with whom it was had, every time. */
function haystack(e: DiaryEntry, tastings: DiaryEntry[], t: TFunction): string {
  const wine = e.vintage_row?.wine;
  return foldSearch(
    [
      wine?.name,
      wine?.producer,
      wine?.appellation,
      wine?.region,
      wine?.country,
      countryName(wine?.country, t),
      wine?.wine_type,
      wineTypeLabel(wine?.wine_type),
      ...(wine?.grapes ?? []),
      e.vintage_row?.vintage,
      ...tastings.flatMap((x) => [formatMonth(x.tasted_on), x.place, x.company, x.notes]),
    ]
      .filter(Boolean)
      .join(" "),
  );
}

export type WineHit = { entry: DiaryEntry; times: number };

/**
 * One row per wine and year, showing the last time it was rated, or its latest
 * tasting. Every word has to match somewhere; accents don't matter. Expects
 * entries newest first.
 */
export function searchWines(
  entries: DiaryEntry[],
  opts: { q: string; type?: string; good?: boolean; best?: boolean },
  t: TFunction,
): WineHit[] {
  const words = foldSearch(opts.q).trim().split(/\s+/).filter(Boolean);
  const hits = new Map<string, WineHit & { tastings: DiaryEntry[] }>();
  for (const entry of entries) {
    const key = entry.vintage_row?.id ?? entry.id;
    const seen = hits.get(key);
    if (seen) {
      seen.times += 1;
      seen.tastings.push(entry);
      if (!seen.entry.rating && entry.rating) seen.entry = entry;
      continue;
    }
    hits.set(key, { entry, times: 1, tastings: [entry] });
  }
  const rows = [...hits.values()].filter(({ entry, tastings }) => {
    if (opts.type && entry.vintage_row?.wine?.wine_type !== opts.type) return false;
    if (opts.good && (entry.rating ?? 0) < 4) return false;
    if (!words.length) return true;
    const hay = haystack(entry, tastings, t);
    return words.every((w) => hay.includes(w));
  });
  // Array.sort is stable, so equal ratings stay newest first.
  return opts.best ? rows.sort((a, b) => (b.entry.rating ?? 0) - (a.entry.rating ?? 0)) : rows;
}

/** "Producer, 2019", without repeating the producer when it is the wine's name. */
export function wineSubtitle(e: DiaryEntry, withPlace = false): string {
  const wine = e.vintage_row?.wine;
  const producer = wine?.producer === wine?.name ? null : wine?.producer;
  const area = wine?.appellation ?? wine?.region;
  return [producer ?? (withPlace ? null : area), withPlace ? area : null, e.vintage_row?.vintage]
    .filter(Boolean)
    .join(", ");
}

/** A small, steady tilt per wine, so the page looks pasted by hand. */
export function tilt(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 997;
  const deg = (h / 996) * 2.6 - 1.3;
  return Math.abs(deg) < 0.4 ? (deg < 0 ? -0.6 : 0.6) : deg;
}
