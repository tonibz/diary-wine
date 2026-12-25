/**
 * Finding a taste-profile key (a grape, region or country) in the words printed
 * on a wine-list line. Substring matching is wrong here: "sauvignon" is inside
 * "cabernet sauvignon" and "port" is inside "portugal".
 */

const words = (value: string): string[] =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** Names that mean the same grape. */
const SAME_GRAPE: string[][] = [["sauvignon", "sauvignon blanc"]];

/** Grapes whose name contains a shorter name that is (or looks like) another grape. */
const COMPOUND_GRAPES = [
  "cabernet sauvignon", "cabernet franc", "cabernet gernischt", "ruby cabernet",
  "sauvignon blanc", "sauvignon gris", "sauvignon vert",
  "pinot noir", "pinot nero", "pinot gris", "pinot grigio", "pinot blanc", "pinot bianco",
  "pinot meunier", "pinot auxerrois",
  "chenin blanc", "ugni blanc", "grenache blanc", "grenache gris", "grenache noir",
  "garnacha blanca", "garnacha tinta", "garnacha tintorera", "garnacha peluda",
  "petit verdot", "petite sirah", "petit manseng", "gros manseng",
  "muscat blanc", "muscat ottonel", "muscat of alexandria", "moscato bianco", "moscato giallo",
  "moscatel de alejandria", "moscatel de grano menudo",
  "malvasia nera", "malvasia bianca", "malvasia istriana",
  "trebbiano toscano", "trebbiano spoletino", "trebbiano di soave",
  "touriga nacional", "touriga franca", "tinta roriz", "tinta barroca", "tinta de toro",
  "tinto fino", "tinta fina", "nero d avola", "nero di troia",
  "gamay noir", "merlot blanc", "syrah blanc", "tempranillo blanco", "carignan blanc",
  "melon de bourgogne", "picpoul noir", "terret noir", "terret blanc",
].map(words);

function startsOf(text: string[], phrase: string[]): number[] {
  const out: number[] = [];
  if (!phrase.length) return out;
  for (let i = 0; i + phrase.length <= text.length; i++) {
    let hit = true;
    for (let k = 0; k < phrase.length; k++) {
      if (text[i + k] !== phrase[k]) {
        hit = false;
        break;
      }
    }
    if (hit) out.push(i);
  }
  return out;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);

/** Whole words only: "port" is not in "portugal", "rioja" is in "rioja alta". */
export function wholeWordInText(key: string, text: string): boolean {
  return startsOf(words(text), words(key)).length > 0;
}

/**
 * Is this grape on the line? Whole words only, and never when the words are
 * just part of a longer, different grape printed on the line or listed for the
 * item ("sauvignon" inside "cabernet sauvignon", "pinot" inside "pinot noir").
 * Sauvignon and Sauvignon Blanc are one grape.
 */
export function grapeKeyInText(
  key: string,
  text: string,
  itemGrapes: readonly string[] = [],
  otherGrapes: Iterable<string> = [],
): boolean {
  const k = words(key);
  if (!k.length) return false;
  const group = SAME_GRAPE.map((g) => g.map(words)).find((g) => g.some((v) => same(v, k)));
  const variants = group ?? [k];
  const isVariant = (name: string[]) => variants.some((v) => same(v, name));

  const listed = itemGrapes.map(words).filter((g) => g.length);
  const candidates = [...COMPOUND_GRAPES, ...listed, ...[...otherGrapes].map(words)];
  /** A different grape whose name contains one of ours. */
  const longerThan = (v: string[]) =>
    candidates.filter((c) => c.length > v.length && !isVariant(c) && startsOf(c, v).length > 0);

  // The item's own grape list is the best evidence: a listed longer grape with
  // ours not listed means the words belong to that longer grape.
  if (
    listed.some((g) => variants.some((v) => g.length > v.length && !isVariant(g) && startsOf(g, v).length > 0)) &&
    !listed.some(isVariant)
  ) {
    return false;
  }

  const line = words(text);
  return variants.some((v) => {
    const longer = longerThan(v);
    return startsOf(line, v).some(
      (at) =>
        !longer.some((l) =>
          startsOf(line, l).some((from) => from <= at && from + l.length >= at + v.length),
        ),
    );
  });
}
