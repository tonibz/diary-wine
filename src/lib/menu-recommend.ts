import { supabase } from "@/integrations/supabase/client";
import { captureClientError } from "@/lib/sentry-browser";
import { errorFields, toError } from "@/lib/to-error";
import { withTimeout } from "@/lib/with-timeout";
import { withValidSession } from "@/lib/session-guard";
import { normalise, type DiaryWine, type MenuItemRow } from "@/lib/menu-match";
import { grapeKeyInText, wholeWordInText } from "@/lib/grape-match";
import { i18next } from "@/i18n";
import { wineTypeLabel } from "@/lib/wine-type";
import { toDate } from "@/lib/format";
import { countryName } from "@/lib/country-name";

/**
 * Recommendation and reference bookkeeping. Never shown to the user — the
 * suggestions still render — but a gap in these tables has to reach Sentry.
 */
function reportQuiet(what: string, error: unknown) {
  console.error(what, error);
  captureClientError(toError(error), {
    area: "menu-recommend",
    what,
    ...errorFields(error),
  });
}



/**
 * Recommendation is deliberately independent of the wines catalogue. A parsed
 * menu line already carries name, producer, grapes, region, country, colour and
 * price, so it can be scored against the palate on its own. Catalogue matching
 * only ever adds the "you've had this" note on top; if it fails completely the
 * suggestions below are unaffected.
 */

export const MIN_RATED_FOR_SUGGESTIONS = 5;

function titleCase(s: string) {
  return s.replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, c: string) => gap + c.toLocaleUpperCase());
}

type Kind = "type" | "country" | "region" | "appellation" | "grape";

/** How far a kind of wine sits above or below the person's average, from few or many bottles. */
type Effects = Record<Kind, Map<string, number>>;

type Known = { region: string; country: string; grape: string };

export type TasteProfile = {
  /** only rated, tasted entries count: wishlist and unrated never do */
  ratedCount: number;
  /** the average rating, out of 5 */
  average: number;
  effects: Effects;
  /** normalised region or country -> the way the diary spells it */
  places: Map<string, string>;
  /** normalised appellation or region -> what the diary knows about wines from there */
  within: Map<string, Known>;
  wines: DiaryWine[];
};

/**
 * Bottles needed before a kind of wine counts for half of its own average.
 * Checked against T's 316 ratings: anything from half to double gives the same picks.
 */
const DOUBT: Record<Kind, number> = { type: 10, country: 10, region: 5, appellation: 5, grape: 8 };

const unique = (keys: string[]) => [...new Set(keys.filter(Boolean))];

function keysOf(e: DiaryWine, kind: Kind): string[] {
  if (kind === "type") return unique([normalise(e.wine_type)]);
  if (kind === "country") return unique([normalise(e.country)]);
  if (kind === "grape") return unique(e.grapes.map((g) => normalise(g)));
  if (kind === "region") return unique([normalise(e.region)]);
  // An appellation spelled like its region would count twice.
  return unique([normalise(e.appellation)]).filter((a) => a !== normalise(e.region));
}

/** The commonest value, if it makes up at least this share of the list. */
function usual(values: string[], share = 0.5): string {
  const count = new Map<string, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  const [value, times] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return times >= values.length * share ? value : "";
}

const KINDS: Kind[] = ["type", "country", "region", "appellation", "grape"];

/** The mean of what is known about these keys; unknown ones say nothing either way. */
function effectOf(effects: Effects, kind: Kind, keys: string[]): number {
  const known = keys.flatMap((k) => effects[kind].get(k) ?? []);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
}

/**
 * The palate, from ratings. Each kind of wine gets the difference it makes once
 * the others are accounted for, pulled towards zero when there are few bottles.
 * A low rating counts against a wine as much as a high one counts for it.
 */
export function buildTasteProfile(entries: DiaryWine[]): TasteProfile {
  const wines = entries.filter((e) => e.rating != null && e.rating > 0);
  const average = wines.length ? wines.reduce((sum, e) => sum + (e.rating ?? 0), 0) / wines.length : 0;
  const effects: Effects = { type: new Map(), country: new Map(), region: new Map(), appellation: new Map(), grape: new Map() };
  const keyed = wines.map((e) => ({
    rating: e.rating ?? 0,
    keys: {
      type: keysOf(e, "type"),
      country: keysOf(e, "country"),
      region: keysOf(e, "region"),
      appellation: keysOf(e, "appellation"),
      grape: keysOf(e, "grape"),
    },
  }));
  for (let round = 0; round < 8; round++) {
    for (const kind of KINDS) {
      const sums = new Map<string, { total: number; count: number }>();
      for (const { rating, keys } of keyed) {
        let left = rating - average;
        for (const other of KINDS) if (other !== kind) left -= effectOf(effects, other, keys[other]);
        for (const key of keys[kind]) {
          const sum = sums.get(key) ?? { total: 0, count: 0 };
          sum.total += left;
          sum.count += 1;
          sums.set(key, sum);
        }
      }
      effects[kind] = new Map([...sums].map(([key, s]) => [key, s.total / (s.count + DOUBT[kind])]));
    }
  }

  const places = new Map<string, string>();
  const from = new Map<string, DiaryWine[]>();
  for (const e of wines) {
    for (const place of [e.region, e.country]) {
      const key = normalise(place);
      if (key && !places.has(key)) places.set(key, (place ?? "").trim());
    }
    for (const area of unique([...keysOf(e, "appellation"), ...keysOf(e, "region")])) {
      from.set(area, [...(from.get(area) ?? []), e]);
    }
  }
  const within: TasteProfile["within"] = new Map();
  for (const [area, list] of from) {
    within.set(area, {
      region: usual(list.map((e) => normalise(e.region))),
      country: usual(list.map((e) => normalise(e.country))),
      // Only where one grape is the rule, as Sangiovese is in Brunello.
      grape: usual(list.map((e) => (e.grapes.length === 1 ? normalise(e.grapes[0]) : "")), 0.7),
    });
  }
  return { ratedCount: wines.length, average, effects, places, within, wines };
}

/* ------------------------------------------------------------------ *
 * Filling in what the list didn't print
 * ------------------------------------------------------------------ */

export type ReferenceFill = {
  appellation: string;
  grapes: boolean;
  wine_type: boolean;
};

export type ScoredItem = {
  item: MenuItemRow;
  /** attributes used for scoring, after any reference fill */
  grapes: string[];
  wine_type: string | null;
  region: string | null;
  country: string | null;
  /** set when the appellations reference supplied grapes or colour */
  filled: ReferenceFill | null;
  score: number;
  reason: string | null;
  /** the user's own tasting, added by catalogue matching only */
  diary: DiaryWine | null;
};

type AppellationRefRow = {
  idx: number;
  name: string;
  country: string | null;
  region: string | null;
  typical_colour: string | null;
  grapes: unknown;
  score: number | string;
};

const REF_THRESHOLD = 0.8;

function toGrapeArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

/**
 * Many lines print a place and no grape ("Chablis", "Txakolina Getaria").
 * Look the printed words up in the Wikipedia-derived appellations table and
 * borrow the grapes and typical colour so those lines can still be scored.
 */
export async function fillFromAppellations(
  items: MenuItemRow[],
): Promise<Map<string, { grapes: string[]; wine_type: string | null; fill: ReferenceFill }>> {
  const out = new Map<
    string,
    { grapes: string[]; wine_type: string | null; fill: ReferenceFill }
  >();
  const needs = items.filter((i) => !i.grapes?.length || !i.wine_type);
  if (!needs.length) return out;

  // Each item contributes its name and its producer as lookup candidates.
  const probes: Array<{ itemId: string; text: string }> = [];
  for (const i of needs) {
    for (const t of [i.parsed_name, i.parsed_producer]) {
      const text = (t ?? "").trim();
      if (text.length >= 3) probes.push({ itemId: i.id, text });
    }
  }
  if (!probes.length) return out;

  // Identical probe texts are sent once; every item sharing a text still
  // receives that text's result through `itemsByText`.
  const uniqueTexts: string[] = [];
  const itemsByText = new Map<string, string[]>();
  for (const p of probes) {
    const ids = itemsByText.get(p.text);
    if (ids) ids.push(p.itemId);
    else {
      itemsByText.set(p.text, [p.itemId]);
      uniqueTexts.push(p.text);
    }
  }

  const { data, error } = await withTimeout(
    withValidSession(async () =>
      supabase.rpc(
        "lookup_appellations" as never,
        {
          _names: uniqueTexts,
        } as never,
      ),
    ),
    15_000,
    "Appellation lookup timed out",
  );

  if (error) {
    reportQuiet("lookup_appellations failed", error);
    return out;
  }

  const best = new Map<string, AppellationRefRow>();
  for (const row of (data ?? []) as unknown as AppellationRefRow[]) {
    const text = uniqueTexts[row.idx - 1];
    if (text === undefined) continue;
    if (Number(row.score) < REF_THRESHOLD) continue;
    for (const itemId of itemsByText.get(text) ?? []) {
      const prev = best.get(itemId);
      if (!prev || Number(row.score) > Number(prev.score)) best.set(itemId, row);
    }
  }

  for (const item of needs) {
    const ref = best.get(item.id);
    if (!ref) continue;
    const refGrapes = toGrapeArray(ref.grapes);
    const wantGrapes = !item.grapes?.length && refGrapes.length > 0;
    const wantType = !item.wine_type && !!ref.typical_colour;
    if (!wantGrapes && !wantType) continue;
    out.set(item.id, {
      grapes: wantGrapes ? refGrapes : (item.grapes ?? []),
      wine_type: wantType ? (ref.typical_colour ?? null) : item.wine_type,
      fill: { appellation: ref.name, grapes: wantGrapes, wine_type: wantType },
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Scoring
 * ------------------------------------------------------------------ */

/** Words printed on the line, used to recognise a region or country the parser didn't split out. */
function lineText(item: MenuItemRow) {
  return normalise(
    `${item.parsed_name ?? ""} ${item.parsed_producer ?? ""} ${item.section_heading ?? ""} ${item.raw_text ?? ""}`,
  );
}

function monthOf(date: string) {
  const d = toDate(date);
  return d ? d.toLocaleDateString(i18next.language, { month: "long" }) : null;
}

function praise(e: DiaryWine) {
  if (e.rating) return i18next.t("recommend.praise.rated", { count: e.rating });
  const m = monthOf(e.tasted_on);
  return m
    ? i18next.t("recommend.praise.enjoyedInMonth", { month: m })
    : i18next.t("recommend.praise.enjoyed");
}

/**
 * How far above the person's average for its colour a wine must be to be suggested. A short
 * diary can only hint, so the bar starts near zero and rises to 0.15.
 */
const margin = (ratings: number) => (0.15 * ratings) / (ratings + 30);

/** The well-liked diary wine most like this line, to explain the suggestion with. */
function closest(
  profile: TasteProfile,
  line: { type: string; grapes: string[]; appellations: string[]; regions: string[]; country: string },
): { wine: DiaryWine; grape: string | null; alike: boolean } | null {
  let best: { wine: DiaryWine; grape: string | null; alike: boolean; closeness: number } | null = null;
  for (const wine of profile.wines) {
    const rating = wine.rating ?? 0;
    if (rating < 4 || rating <= profile.average) continue;
    if (line.type && wine.wine_type && normalise(wine.wine_type) !== line.type) continue;
    const grapes = keysOf(wine, "grape");
    const grape = line.grapes.find((g) => grapes.includes(g)) ?? null;
    const appellation = keysOf(wine, "appellation").some((a) => line.appellations.includes(a));
    const region = keysOf(wine, "region").some((a) => line.regions.includes(a));
    const country = line.country !== "" && normalise(wine.country) === line.country;
    if (!grape && !appellation && !region && !country) continue;
    const closeness = (grape ? 2 : 0) + (appellation ? 1.5 : 0) + (region ? 1.5 : 0) + (country ? 0.5 : 0) + rating * 0.4;
    // Newest first, so a tie goes to the wine they remember best.
    if (!best || closeness > best.closeness) best = { wine, grape, alike: !!grape || appellation || region, closeness };
  }
  return best;
}

export function scoreItem(
  item: MenuItemRow,
  profile: TasteProfile,
  filled: { grapes: string[]; wine_type: string | null; fill: ReferenceFill } | undefined,
): ScoredItem {
  const grapes = filled?.grapes.length ? filled.grapes : (item.grapes ?? []);
  const wine_type = filled?.wine_type ?? item.wine_type ?? null;
  const text = lineText(item);
  const { effects, within, places } = profile;

  // The parser doesn't return region or country columns, so recognise them from
  // the printed words. Whole words only, and never part of a longer grape name
  // ("sauvignon" inside "cabernet sauvignon").
  const type = normalise(wine_type);
  const inText = (kind: Kind) =>
    [...effects[kind].keys()].filter((key) => key.length >= 4 && wholeWordInText(key, text));
  const appellations = inText("appellation");
  const printed = unique([...appellations, ...inText("region")]);
  const known = printed.flatMap((a) => within.get(a) ?? []);
  // "Barolo" on its own still says Piedmont, Italy and Nebbiolo.
  const regions = unique([...inText("region"), ...known.map((k) => k.region)]);
  // "Spain, Portugal & Greece" as a heading says nothing about one wine.
  const countries = inText("country");
  const country = (countries.length === 1 ? countries[0] : undefined) ?? known.map((k) => k.country).find(Boolean) ?? "";

  const listed = unique(grapes.map((g) => normalise(g)));
  const named = listed.length
    ? listed
    : [...effects.grape.keys()].filter(
        (key) =>
          key.length >= 4 &&
          // The town in "Vino Nobile di Montepulciano" is not the grape of that name.
          !(key === "montepulciano" && /\bdi montepulciano\b/.test(text)) &&
          grapeKeyInText(key, text, grapes, effects.grape.keys()),
      );
  const grapeKeys = named.length ? named : unique(appellations.map((a) => within.get(a)?.grape ?? ""));

  // Reds are compared with reds: someone asking for one wants the best of those.
  const usualForType = profile.average + effectOf(effects, "type", [type]);
  const expected =
    usualForType +
    effectOf(effects, "country", [country]) +
    effectOf(effects, "grape", grapeKeys) +
    effectOf(effects, "region", regions) +
    effectOf(effects, "appellation", appellations);

  // A recommendation must always name the diary wine behind it.
  const like =
    profile.ratedCount > 0 && expected >= usualForType + margin(profile.ratedCount)
      ? closest(profile, { type, grapes: grapeKeys, appellations, regions, country })
      : null;
  const region = regions.map((a) => places.get(a)).find(Boolean) ?? null;
  const countryLabel = places.get(country) ?? null;
  let reason: string | null = null;
  if (like) {
    // Only name a grape the list or the name gives; one worked out from the place stays unsaid.
    const grape = like.grape && named.includes(like.grape) ? like.grape : named[0];
    const where = region ?? countryLabel;
    const what = grape
      ? titleCase(grapes.find((g) => normalise(g) === grape) ?? grape)
      : wine_type
        ? i18next.t("recommend.wineTypeGeneric", {
            type: wineTypeLabel(wine_type).toLowerCase(),
            context: wine_type,
          })
        : i18next.t("recommend.wineGeneric");
    // Sharing only the country is not being alike, so say just that.
    reason = i18next.t(like.alike ? "recommend.reason" : "recommend.reasonCountry", {
      country: countryLabel ? countryName(countryLabel, i18next.t) : "",
      head: where ? i18next.t("recommend.headWithPlace", { what, where }) : what,
      name: like.wine.name,
      praise: praise(like.wine),
    });
  }

  return {
    item,
    grapes,
    wine_type,
    region,
    country: countryLabel,
    filled: filled?.fill ?? null,
    // The rating expected for this wine, from 1 to 5, as a number from 0 to 1.
    score: Math.round(Math.min(1, Math.max(0, (expected - 1) / 4)) * 1000) / 1000,
    reason,
    diary: null,
  };
}

/**
 * Score every readable line on the list. Never touches the wines table, so the
 * suggestions stand up even when catalogue matching is unavailable.
 */
export async function recommendMenu(
  items: MenuItemRow[],
  profile: TasteProfile,
): Promise<ScoredItem[]> {
  let filled = new Map<
    string,
    { grapes: string[]; wine_type: string | null; fill: ReferenceFill }
  >();
  try {
    filled = await fillFromAppellations(items);
  } catch (err) {
    // The reference is a bonus, not a dependency.
    reportQuiet("Appellation fill failed", err);
  }
  return items.map((item) => scoreItem(item, profile, filled.get(item.id)));
}

/**
 * Log every scored item, not only the ones shown, so the suggestions can be
 * measured later against what the user actually ordered.
 */
export async function logRecommendations(args: {
  userId: string;
  scanId: string;
  scored: ScoredItem[];
  ratedCount: number;
}): Promise<void> {
  if (!args.scored.length) return;
  const ranked = [...args.scored].sort((a, b) => b.score - a.score);
  const rankOf = new Map(ranked.map((s, i) => [s.item.id, i + 1]));
  const rows = args.scored.map((s) => ({
    user_id: args.userId,
    menu_scan_id: args.scanId,
    menu_item_id: s.item.id,
    score: s.score,
    reason: s.reason,
    rank: rankOf.get(s.item.id) ?? null,
    profile_entry_count: args.ratedCount,
  }));
  const { error } = await supabase
    .from("recommendations" as never)
    .upsert(rows as never, { onConflict: "menu_item_id" });
  if (error) reportQuiet("recommendations log failed", error);
}

/** The direct measure of whether a suggestion was any good. */
export async function markRecommendationActedOn(menuItemId: string): Promise<void> {
  const { error } = await supabase
    .from("recommendations" as never)
    .update({ acted_on: true } as never)
    .eq("menu_item_id", menuItemId);
  if (error) reportQuiet("recommendation acted_on failed", error);
}

/**
 * The "you've had this" note. This is the ONLY part that depends on catalogue
 * matching, and it is layered on top of already-scored items.
 */
export function attachDiary(scored: ScoredItem[], entries: DiaryWine[]): ScoredItem[] {
  const byWineId = new Map<string, DiaryWine>();
  for (const e of entries) {
    const prev = byWineId.get(e.wineId);
    if (!prev || (e.rating ?? 0) > (prev.rating ?? 0)) byWineId.set(e.wineId, e);
  }
  return scored.map((s) => {
    let diary: DiaryWine | null = s.item.matched_wine_id
      ? (byWineId.get(s.item.matched_wine_id) ?? null)
      : null;
    if (!diary) {
      const t = lineText(s.item);
      for (const e of entries) {
        const n = normalise(e.name);
        const p = normalise(e.producer);
        // Name alone flags every "Cabernet Sauvignon" on every list; require the
        // producer too. A name that is just the producer says nothing about the cuvée.
        if (n.length < 6 || p.length < 4 || p.includes(n)) continue;
        if (t.includes(n) && t.includes(p)) {
          if (!diary || (e.rating ?? 0) > (diary.rating ?? 0)) diary = e;
        }
      }
    }
    return diary ? { ...s, diary } : s;
  });
}
