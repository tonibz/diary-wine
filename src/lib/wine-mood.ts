import { normalise } from "@/lib/menu-match";

/**
 * For someone whose taste isn't known yet: what they feel like tonight, answered
 * with the wines on this list that usually drink that way. General wine knowledge
 * by grape, never presented as the person's own taste.
 */
export type Mood = "lightRed" | "boldRed" | "crispWhite" | "richWhite" | "bubbles" | "rose" | "orange";

export const MOODS: Mood[] = ["lightRed", "boldRed", "crispWhite", "richWhite", "bubbles", "rose", "orange"];

const set = (names: string) => new Set(names.split(",").map((n) => n.trim()));

const LIGHT_RED = set(
  "pinot noir, pinot nero, spatburgunder, blauburgunder, gamay, gamay noir, mencia, jaen, frappato, schiava, vernatsch, trollinger, dolcetto, grignolino, freisa, cinsault, cinsaut, trousseau, bastardo, poulsard, ploussard, zweigelt, blaufrankisch, lemberger, kekfrankos, sankt laurent, st laurent, corvina, corvina veronese, molinara, bardolino, nerello mascalese, nerello cappuccio, valdiguie, pineau d aunis, pais, listan negro, listan prieto, trepat, ciliegiolo, pelaverga, rossese, marzemino, schiava gentile, plousard, mondeuse, mondeuse noire",
);
const BOLD_RED = set(
  "cabernet, cabernet sauvignon, cabernet franc, merlot, malbec, cot, auxerrois, syrah, shiraz, mourvedre, mataro, monastrell, tannat, petite sirah, durif, zinfandel, primitivo, nebbiolo, aglianico, touriga nacional, touriga franca, tinta roriz, tinta barroca, tempranillo, tinto fino, tinta fina, tinta de toro, tinta del pais, cencibel, ull de llebre, negroamaro, nero d avola, calabrese, montepulciano, sagrantino, carmenere, sangiovese, sangiovese grosso, brunello, prugnolo gentile, morellino, petit verdot, grenache, grenache noir, garnacha, garnacha tinta, garnatxa, garnatxa negra, garnatxa peluda, lledoner negre, cannonau, carignan, carinena, carinyena, mazuelo, samso, graciano, bobal, lagrein, teroldego, refosco, saperavi, xinomavro, agiorgitiko, baga, alicante bouschet, alicante, garnacha tintorera, pinotage, manto negro, callet, casavecchia, pallagrello nero, nero di troia, uva di troia, corvinone, rondinella, plavac mali, kadarka, feteasca neagra, vranac, norton",
);
const CRISP_WHITE = set(
  "sauvignon blanc, sauvignon, riesling, albarino, alvarinho, pinot grigio, pinot bianco, pinot blanc, weissburgunder, gruner veltliner, vermentino, rolle, pigato, verdejo, hondarrabi zuri, hondarribi zuri, melon de bourgogne, melon, muscadet, assyrtiko, picpoul, picpoul blanc, piquepoul, chenin blanc, chenin, xarel lo, xarello, cartoixa vermella, macabeo, parellada, garganega, arneis, cortese, aligote, silvaner, sylvaner, verdicchio, falanghina, greco, carricante, treixadura, loureiro, arinto, trajadura, chasselas, furmint, malagousia, moschofilero, savagnin, jacquere, altesse, friulano, sauvignonasse, ribolla gialla, grillo, inzolia, insolia, catarratto, cataratto, trebbiano, ugni blanc, colombard, folle blanche, airen, vernaccia, bianchetta, listan blanco, palomino, palomino fino, prensal, moll, avesso, azal, fernao pires, torrontes, txakoli",
);
const RICH_WHITE = set(
  "chardonnay, viognier, marsanne, roussanne, gewurztraminer, fiano, godello, pinot gris, grenache blanc, garnacha blanca, garnatxa blanca, viura, clairette, bourboulenc, muscat, moscato, malvasia, malvasia bianca, malvasia istriana, moscatel, moscato bianco, zibibbo, petit manseng, gros manseng, encruzado, antao vaz, tempranillo blanco, pecorino, vitovska, timorasso, coda di volpe, robola",
);

type Line = { wine_type: string | null; grapes: string[]; text: string };

/** Named on the line, these win over the grape: a Chablis is crisp although Chardonnay is usually rich. */
const CRISP_PLACES = /\b(chablis|muscadet|vinho verde|txakoli|txakolina)\b/;

const BOLD_PLACES = /\b(amarone|ripasso|recioto|sagrantino|sforzato)\b/;

/** For lines that print a place and no grape. */
const PLACES: Array<[RegExp, Mood]> = [
  [/\b(sancerre|pouilly fume|rias baixas|gavi|soave|rueda|picpoul|lugana|entre deux mers|white bordeaux)\b/, "crispWhite"],
  [/\b(meursault|puligny|chassagne|corton|condrieu|pouilly fuisse|macon|burgundy|bourgogne|rioja blanco)\b/, "richWhite"],
  [/\b(beaujolais|morgon|fleurie|brouilly|chiroubles|julienas|volnay|mercurey|gevrey|pommard|chambolle|vosne|burgundy|bourgogne|bierzo|valpolicella|etna)\b/, "lightRed"],
  [/\b(barolo|barbaresco|brunello|montalcino|montepulciano|amarone|priorat|montsant|ribera del duero|bordeaux|pauillac|margaux|saint julien|saint estephe|st emilion|saint emilion|pomerol|medoc|rhone|chateauneuf|gigondas|cahors|madiran|bandol|hermitage|cornas|cote rotie|rioja|chianti|tuscan|toscana|napa)\b/, "boldRed"],
];

/** How a wine like this usually drinks; null when the line doesn't say enough. */
export function moodOf(line: Line): Mood | null {
  const type = normalise(line.wine_type);
  if (type === "sparkling") return "bubbles";
  if (type === "rose" || type === "orange") return type;
  if (type !== "red" && type !== "white") return null;
  const red = type === "red";
  const light: Mood = red ? "lightRed" : "crispWhite";
  const full: Mood = red ? "boldRed" : "richWhite";
  const text = normalise(line.text);
  if (!red && CRISP_PLACES.test(text)) return "crispWhite";
  // Made from light Corvina, but from dried grapes: an Amarone is as big as they come.
  if (red && BOLD_PLACES.test(text)) return "boldRed";
  const grapes = line.grapes.map((g) => normalise(g));
  const lighter = grapes.filter((g) => (red ? LIGHT_RED : CRISP_WHITE).has(g)).length;
  const fuller = grapes.filter((g) => (red ? BOLD_RED : RICH_WHITE).has(g)).length;
  if (lighter !== fuller) return lighter > fuller ? light : full;
  return PLACES.find(([words, mood]) => (mood === light || mood === full) && words.test(text))?.[1] ?? null;
}

type Priced = { price: number | null; grape: string };

/**
 * Up to `most` of them: not the cheapest and not a splurge (about a third of the way up their prices), and different grapes before a second of the same.
 */
export function pickForMood<T>(wines: T[], read: (wine: T) => Priced, most: number): T[] {
  const prices = wines.flatMap((w) => read(w).price ?? []).sort((a, b) => a - b);
  const target = prices[Math.floor(prices.length * 0.3)] ?? 0;
  const far = (w: T) => {
    const { price } = read(w);
    return price == null ? Number.POSITIVE_INFINITY : Math.abs(price - target);
  };
  const near = [...wines].sort((a, b) => (far(a) === far(b) ? 0 : far(a) - far(b)));
  const first = near.filter((w, i) => near.findIndex((o) => read(o).grape === read(w).grape) === i);
  return [...first, ...near.filter((w) => !first.includes(w))].slice(0, most);
}
