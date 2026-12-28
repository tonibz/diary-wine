import type { DiaryEntry } from "@/lib/diary-entries";

export const MIN_RATED = 5;
/** Below this, an average says more about one bottle than about a taste. */
const MIN_WINES = 3;

export type Average = { name: string; count: number; average: number };
export type TastePair = { grape: string; sides: Array<Average & { entry: DiaryEntry }> };
export type RatedTaste = {
  rated: number;
  grapes: Average[];
  /** true when only the two best and two worst grapes are shown, because there are more */
  extremes: boolean;
  countries: Average[];
  /** the country drunk most and the one rated best, when both have enough wines */
  most: string | null;
  best: string | null;
  pair: TastePair | null;
};

const mean = (list: DiaryEntry[]) => list.reduce((sum, e) => sum + (e.rating ?? 0), 0) / list.length;

function groupBy(list: DiaryEntry[], keys: (e: DiaryEntry) => Array<string | null | undefined>) {
  const groups = new Map<string, { name: string; list: DiaryEntry[] }>();
  for (const e of list) {
    const names = new Set((keys(e) ?? []).map((k) => k?.trim()).filter((k): k is string => !!k));
    for (const name of names) {
      const id = name.toLowerCase();
      const group = groups.get(id);
      if (group) group.list.push(e);
      else groups.set(id, { name, list: [e] });
    }
  }
  return [...groups.values()];
}

const averages = (groups: ReturnType<typeof groupBy>, min: number): Average[] =>
  groups
    .filter((g) => g.list.length >= min)
    .map((g) => ({ name: g.name, count: g.list.length, average: mean(g.list) }));

/** "Chianti Classico Riserva" and "Chianti Colli Fiorentini" are both Chianti here. */
function area(e: DiaryEntry): string | null {
  const a = e.vintage_row?.wine?.appellation?.trim();
  if (!a) return null;
  if (/^chianti\b/i.test(a)) return "Chianti";
  return a.replace(/\s+(docg?|doca|do|aoc|aop|igt|igp|riserva|reserva)$/i, "");
}

/** One grape that does well in one place and not in another, if there is a clear case. */
function findPair(wines: DiaryEntry[]): TastePair | null {
  let best: { pair: TastePair; weight: number } | null = null;
  const single = wines.filter((e) => e.vintage_row?.wine?.grapes?.length === 1);
  for (const grape of groupBy(single, (e) => e.vintage_row?.wine?.grapes ?? [])) {
    const areas = groupBy(grape.list, (e) => [area(e)])
      .filter((g) => g.list.length >= MIN_WINES + 1)
      .map((g) => ({ ...g, average: mean(g.list) }))
      .sort((a, b) => b.average - a.average);
    if (areas.length < 2) continue;
    const ends = [areas[0], areas[areas.length - 1]];
    const gap = ends[0].average - ends[1].average;
    if (gap < 0.5) continue;
    const weight = gap * Math.min(ends[0].list.length, ends[1].list.length);
    if (best && best.weight >= weight) continue;
    best = {
      weight,
      pair: {
        grape: grape.name,
        sides: ends.map((g) => ({
          name: g.name,
          count: g.list.length,
          average: g.average,
          entry: g.list.find((e) => e.display_photo) ?? g.list[0],
        })),
      },
    };
  }
  return best?.pair ?? null;
}

/** What the ratings say. One vote per wine and year: its latest rating. Expects entries newest first. */
export function tasteFromRatings(entries: DiaryEntry[]): RatedTaste {
  const seen = new Set<string>();
  const wines = entries.filter((e) => {
    const key = e.vintage_row?.id ?? e.id;
    if (!e.rating || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const byCount = (a: Average, b: Average) => b.count - a.count;
  const byAverage = (a: Average, b: Average) => b.average - a.average;

  const countries = averages(groupBy(wines, (e) => [e.vintage_row?.wine?.country]), MIN_WINES).sort(byCount);
  // With a long diary, only grapes with a fair share of it: one lucky bottle proves nothing.
  const grapes = averages(
    groupBy(wines, (e) => e.vintage_row?.wine?.grapes ?? []),
    Math.max(MIN_WINES, Math.ceil(wines.length * 0.035)),
  ).sort(byAverage);
  const solid = countries.filter((c) => c.count >= MIN_RATED);
  return {
    rated: wines.length,
    grapes: grapes.length > 4 ? [...grapes.slice(0, 2), ...grapes.slice(-2)] : grapes,
    extremes: grapes.length > 4,
    countries: countries.slice(0, 5).sort(byAverage),
    most: solid[0]?.name ?? null,
    best: solid.length > 1 ? [...solid].sort(byAverage)[0].name : null,
    pair: findPair(wines),
  };
}
