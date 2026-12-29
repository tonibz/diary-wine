import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { countryName } from "@/lib/country-name";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { ChevronDown, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StarRating } from "@/components/StarRating";
import { Loop } from "@/components/Ink";
import { InkChoice } from "@/components/PageTabs";
import { foldSearch } from "@/lib/diary-entries";
import { cn } from "@/lib/utils";
import {
  deleteMenuItem,
  loadTasteContext,
  servingLabel,
  setScanCurrency,
  setScanServingBasis,
  updateMenuItem,
  type MenuItemRow,
} from "@/lib/menu-match";
import {
  attachDiary,
  buildTasteProfile,
  logRecommendations,
  recommendMenu,
  MIN_RATED_FOR_SUGGESTIONS,
  type ScoredItem,
} from "@/lib/menu-recommend";
import { addMenuItemAsTasted, addMenuItemToWishlist } from "@/lib/menu-actions";
import { withTimeout } from "@/lib/with-timeout";
import { createStageTimer } from "@/lib/stage-timer";
import { SignedOutError } from "@/lib/session-guard";
import { formatDate, formatMoney } from "@/lib/format";
import { wineTypeLabel } from "@/lib/wine-type";
import { MOODS, moodOf, pickForMood, type Mood } from "@/lib/wine-mood";
import { CURRENCY_OPTIONS, currencyForCountry } from "@/lib/currency";



const MIN_RECOMMEND_SCORE = 0.15;
/** Scores run from 0 to 1 for ratings from 1 to 5, so this is 0.3 of a glass. */
const NEARLY_AS_GOOD = 0.075;
const ALCOHOL_FREE = /\b(non|low|no|zero|sin|bajo en)[\s-]+alcohol|alcohol[\s-]+free|dealcoholi/i;
const MAX_RECOMMENDATIONS = 3;
/** Beyond this many wines the matches come first, with a choice of colour and price. */
const SHORT_LIST = 8;
/** Beyond this many nobody reads the list top to bottom: it is folded, with a search. */
const LONG_LIST = 30;

/** Two round price limits that suit this list: about its cheapest quarter and its cheapest half. */
function priceLimits(prices: number[]): number[] {
  if (prices.length < 8) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const round = (n: number) => {
    const step = n < 100 ? 5 : n < 300 ? 10 : n < 1000 ? 50 : 100;
    return Math.ceil(n / step) * step;
  };
  const limits = [0.25, 0.5].map((q) => round(sorted[Math.floor(q * sorted.length)]));
  // Two limits a few coins apart are one choice.
  if (limits[1] < limits[0] * 1.15) limits.shift();
  return limits.filter((n) => n < sorted[sorted.length - 1]);
}

export function MenuResults({
  items,
  restaurantName,
  userId,
  scanId,
  scanCurrency = null,
  country = null,
  countryCode = null,
  footer,
}: {
  items: MenuItemRow[];
  restaurantName: string | null;
  userId: string;
  scanId: string;
  scanCurrency?: string | null;
  country?: string | null;
  countryCode?: string | null;
  footer?: ReactNode;
}) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [scored, setScored] = useState<ScoredItem[] | null>(null);
  const [ratedCount, setRatedCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [failedMsg, setFailedMsg] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, "wishlist" | "tasted">>({});
  // The wine whose details are open: null until one is chosen, "" once closed.
  const [openId, setOpenId] = useState<string | null>(null);
  // Not offered on short lists.
  const [colour, setColour] = useState("all");
  const [limit, setLimit] = useState("any");
  // Asked only while the diary is too short to know their taste.
  const [chosenMood, setChosenMood] = useState<Mood | null>(null);
  const [query, setQuery] = useState("");
  const [unfolded, setUnfolded] = useState<string[]>([]);
  // Lines the photo cut off: fixed here, or discarded, before they count as wines.
  const [fixes, setFixes] = useState<Record<string, { name: string; producer: string }>>({});
  const [discarded, setDiscarded] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { name: string; producer: string }>>({});
  // A whole page corrected in one tap, e.g. glass prices read as bottle prices.
  const [servingFix, setServingFix] = useState<Record<string, MenuItemRow>>({});
  const [servingBusy, setServingBusy] = useState(false);
  // The user's choice wins over the model's answer and over the country guess.
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
  const [currencyBusy, setCurrencyBusy] = useState(false);
  const readCurrency = scanCurrency ?? items.find((i) => i.currency)?.currency ?? null;
  const derivedCurrency = readCurrency ? null : currencyForCountry(country, countryCode);
  const shownCurrency = chosenCurrency ?? readCurrency ?? derivedCurrency;
  const currencyOf = (item: MenuItemRow) =>
    chosenCurrency ?? item.currency ?? readCurrency ?? derivedCurrency;

  async function onChangeCurrency(code: string) {
    try {
      setCurrencyBusy(true);
      await setScanCurrency(scanId, code);
      setChosenCurrency(code);
      toast.success(t("menu.results.currencyChanged", { code }));
    } catch {
      toast.error(t("menu.results.currencyChangeFailed"));
    } finally {
      setCurrencyBusy(false);
    }
  }

  const visible = useMemo(
    () =>
      items
        .filter((i) => !discarded.includes(i.id))
        .map((i) => {
          const base = servingFix[i.id] ?? i;
          const fix = fixes[i.id];
          return fix
            ? {
                ...base,
                parsed_name: fix.name,
                parsed_producer: fix.producer || null,
                truncated: false,
              }
            : base;
        }),
    [items, fixes, discarded, servingFix],
  );


  // A truncated line is a fragment, never a wine: it is never matched and never
  // mixed in with the readable wines.
  const unreadable = useMemo(() => visible.filter((i) => i.truncated), [visible]);
  const readable = useMemo(() => visible.filter((i) => !i.truncated), [visible]);

  useEffect(() => {
    let cancelled = false;
    const mark = createStageTimer("menu-results");
    (async () => {
      setFailed(false);
      setScored(null);
      try {
        mark("recommendations started");
        const taste = await withTimeout(loadTasteContext(userId), 20_000, "Your diary took too long");
        const profile = buildTasteProfile(taste.entries);
        // Scoring is against the profile only — no lookup in the wines table.
        const result = await withTimeout(
          recommendMenu(readable, profile),
          20_000,
          "Scoring took too long",
        );
        if (cancelled) return;
        const withDiary = attachDiary(result, taste.entries);
        setRatedCount(profile.ratedCount);
        setScored(withDiary);
        mark("recommendations finished", { items: withDiary.length });
        if (profile.ratedCount >= MIN_RATED_FOR_SUGGESTIONS) {
          // Every scored item is logged, not only the ones shown.
          void logRecommendations({
            userId,
            scanId,
            scored: withDiary,
            ratedCount: profile.ratedCount,
          });
        }
      } catch (err) {
        mark("recommendations failed");
        console.error("Scoring this list against your taste failed", err);

        if (cancelled) return;
        // The wines were read fine — show them all rather than nothing.
        setFailed(true);
        setFailedMsg(
          err instanceof SignedOutError
            ? t("menu.results.signInAgain")
            : t("menu.results.couldntScore"),
        );
        setRatedCount(null);
        setScored(
          readable.map((item) => ({
            item,
            grapes: item.grapes ?? [],
            wine_type: item.wine_type,
            region: null,
            country: null,
            filled: null,
            score: 0,
            reason: null,
            diary: null,
          })),
        );

      }
    })();
    return () => {
      cancelled = true;
    };
  }, [readable, userId, scanId, reloadKey]);

  const enoughData = ratedCount != null && ratedCount >= MIN_RATED_FOR_SUGGESTIONS;

  /**
   * The parsed wines and their prices come straight from the stored rows, so the
   * list can always render. Scoring only ever replaces this with a richer copy.
   */
  const baseScored = useMemo<ScoredItem[]>(
    () =>
      readable.map((item) => ({
        item,
        grapes: item.grapes ?? [],
        wine_type: item.wine_type,
        region: null,
        country: null,
        filled: null,
        score: 0,
        reason: null,
        diary: null,
      })),
    [readable],
  );

  const plain = scored ?? baseScored;
  const askMood = scored != null && !failed && !enoughData;
  /** What each wine is usually like, for those it could suggest at this price. */
  const moods = useMemo(() => {
    const of = new Map<string, Mood>();
    if (!askMood) return of;
    for (const s of plain) {
      const { id, parsed_name, raw_text, section_heading, page_heading, price } = s.item;
      if (ALCOHOL_FREE.test(`${section_heading} ${page_heading} ${raw_text}`)) continue;
      if (limit !== "any" && (price == null || Number(price) > Number(limit))) continue;
      const found = moodOf({ wine_type: s.wine_type, grapes: s.grapes, text: `${parsed_name} ${raw_text} ${section_heading}` });
      if (found) of.set(id, found);
    }
    return of;
  }, [plain, askMood, limit]);
  const moodChoices = MOODS.filter((m) => [...moods.values()].includes(m));
  const mood = chosenMood && moodChoices.includes(chosenMood) ? chosenMood : null;
  /** While they haven't rated enough, a line can only say what this kind of wine is usually like. */
  const list = useMemo(
    () =>
      askMood
        ? plain.map((s) => {
            const grape = s.grapes.length === 1 ? s.grapes[0] : "";
            const reason =
              mood && moods.get(s.item.id) === mood
                ? [grape, t(`menu.mood.why.${mood}`)].filter(Boolean).join(": ")
                : null;
            return { ...s, reason };
          })
        : plain,
    [plain, askMood, mood, moods, t],
  );

  const guided = list.length > SHORT_LIST;
  const long = list.length > LONG_LIST;
  const colours = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of list) if (s.wine_type) count.set(s.wine_type, (count.get(s.wine_type) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([type]) => type);
  }, [list]);
  const limits = useMemo(
    () => priceLimits(list.flatMap((s) => (s.item.price != null ? [Number(s.item.price)] : []))),
    [list],
  );

  /** The wines that fit the colour and price asked for: everything, on a short list. */
  const fitting = useMemo(
    () =>
      guided
        ? list.filter(
            (s) =>
              (colour === "all" || s.wine_type === colour) &&
              (limit === "any" || (s.item.price != null && Number(s.item.price) <= Number(limit))),
          )
        : list,
    [list, guided, colour, limit],
  );

  /** Up to three wines to suggest, best first. None while the diary says too little. */
  const picks = useMemo(
    () =>
      mood
        ? pickForMood(
            fitting.filter(({ item }) => moods.get(item.id) === mood),
            (s) => ({
              price: s.item.price == null ? null : Number(s.item.price),
              grape: (s.grapes[0] ?? "").toLowerCase(),
            }),
            guided ? MAX_RECOMMENDATIONS : Math.ceil(fitting.length / 4),
          )
      : enoughData && scored
        ? fitting
            .filter((s) => !s.diary && s.reason && s.score >= MIN_RECOMMEND_SCORE)
            .filter(({ item }) => !ALCOHOL_FREE.test(`${item.section_heading} ${item.page_heading} ${item.raw_text}`))
            // Between equals, the cheaper one.
            .sort((a, b) => b.score - a.score || Number(a.item.price ?? 1e6) - Number(b.item.price ?? 1e6))
            // Three of the same kind is one idea: others nearly as good go first.
            .map((s, i, all) => ({
              s,
              later: all[0].score - s.score > NEARLY_AS_GOOD || all.findIndex((o) => o.reason === s.reason) < i,
            }))
            .sort((a, b) => Number(a.later) - Number(b.later))
            .map(({ s }) => s)
            // Marking half of a short list would say nothing.
            .slice(0, guided ? MAX_RECOMMENDATIONS : Math.ceil(fitting.length / 4))
        : [],
    [scored, fitting, guided, enoughData, mood, moods],
  );

  const words = long ? foldSearch(query).trim().split(/\s+/).filter(Boolean) : [];
  const listed = words.length
    ? fitting.filter((s) => {
        const { parsed_name, parsed_producer, parsed_vintage, raw_text, section_heading } = s.item;
        const text = foldSearch([parsed_name, parsed_producer, parsed_vintage, raw_text, section_heading, ...s.grapes].join(" "));
        return words.every((w) => text.includes(w));
      })
    : fitting;

  /** The list as printed: its own headings, in its own order. */
  const sections: Array<{ key: string; title: string; items: ScoredItem[] }> = [];
  for (const s of listed) {
    const title = s.item.section_heading?.trim() || wineTypeLabel(s.wine_type);
    const current = sections[sections.length - 1];
    if (current && current.title === title) current.items.push(s);
    else sections.push({ key: s.item.id, title, items: [s] });
  }

  const open = openId === "" ? null : (list.find((s) => s.item.id === openId) ?? (guided ? null : picks[0]) ?? null);

  function showPick(index: number) {
    const id = picks[index].item.id;
    setOpenId(id);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`line-${id}`)?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }

  async function onFix(item: MenuItemRow) {
    const draft = drafts[item.id] ?? {
      name: item.parsed_name ?? "",
      producer: item.parsed_producer ?? "",
    };
    if (draft.name.trim().length < 3) {
      toast.error(t("menu.results.giveThreeChars"));
      return;
    }
    try {
      setBusy(item.id);
      await updateMenuItem(item.id, {
        parsed_name: draft.name.trim(),
        parsed_producer: draft.producer.trim() || null,
        truncated: false,
      });
      setFixes((f) => ({
        ...f,
        [item.id]: { name: draft.name.trim(), producer: draft.producer.trim() },
      }));
      toast.success(t("menu.results.fixed"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("menu.results.couldNotSaveThat"));
    } finally {
      setBusy(null);
    }
  }

  async function onDiscard(item: MenuItemRow) {
    try {
      setBusy(item.id);
      await deleteMenuItem(item.id);
      setDiscarded((d) => [...d, item.id]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("menu.results.couldNotDiscardThat"));
    } finally {
      setBusy(null);
    }
  }

  async function onWishlist(s: ScoredItem) {
    try {
      setBusy(s.item.id);
      await addMenuItemToWishlist(s.item, userId);
      setDone((d) => ({ ...d, [s.item.id]: "wishlist" }));
      toast.success(t("menu.results.addedToWishlist"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("menu.results.couldNotAddThat"));
    } finally {
      setBusy(null);
    }
  }

  async function onOrdered(s: ScoredItem) {
    try {
      setBusy(s.item.id);
      const entryId = await addMenuItemAsTasted(s.item, userId, restaurantName);
      toast.success(t("menu.results.loggedAddRating"));
      navigate({ to: "/entry/$id", params: { id: entryId } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("menu.results.couldNotLogThat"));
      setBusy(null);
    }
  }

  /** The serving the page as a whole was read as, when most lines agree. */
  const scanBasis = (() => {
    const priced = readable.filter((i) => i.price != null || i.glass_price != null);
    if (priced.length < 2) return null;
    const glass = priced.filter((i) => i.serving_basis === "glass").length;
    const bottle = priced.filter((i) => i.serving_basis === "bottle").length;
    if (glass >= priced.length * 0.6) return "glass" as const;
    if (bottle >= priced.length * 0.6) return "bottle" as const;
    return null;
  })();

  async function onSwitchServing(basis: "glass" | "bottle") {
    try {
      setServingBusy(true);
      const updated = await setScanServingBasis(readable, basis);
      setServingFix(Object.fromEntries(updated.map((u) => [u.id, u])));
      toast.success(basis === "glass" ? t("menu.results.nowGlassPrices") : t("menu.results.nowBottlePrices"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("menu.results.couldNotChangeThat"));
    } finally {
      setServingBusy(false);
    }
  }

  // No render gate: the stored wines and prices show whether or not scoring,
  // matching, appellation lookups or inference checks ever finish.
  const scoring = scored == null;
  const nameOf = (item: MenuItemRow) => item.parsed_name ?? item.raw_text ?? t("menu.results.unnamedWine");

  /** What the price buys is only printed on a line when the page as a whole doesn't say it. */
  const price = (item: MenuItemRow, always = false) => {
    if (item.price == null && item.glass_price == null) return null;
    const serving = always || item.serving_basis !== scanBasis ? servingLabel(item.serving_basis) : "";
    return (
      <span className="flex-none text-right">
        {item.price != null && (
          <span className="block">
            {formatMoney(item.price, currencyOf(item))}
            {serving && <span className="block text-[13px] font-normal text-muted-foreground">{serving}</span>}
          </span>
        )}
        {item.glass_price != null && (
          <span className={cn("block", item.price != null && "text-[13px] font-normal text-muted-foreground")}>
            {formatMoney(item.glass_price, currencyOf(item))} {t("menu.results.perGlass")}
          </span>
        )}
      </span>
    );
  };

  /** `spot` keeps the ids apart when a pick shows both on top and in the list below. */
  const line = (s: ScoredItem, spot: "line" | "full" = "line") => {
    const { item } = s;
    const rank = picks.findIndex((p) => p.item.id === item.id);
    const picked = rank >= 0;
    return (
      <li key={item.id} id={`${spot}-${item.id}`} className="scroll-mt-24">
        <button
          type="button"
          onClick={() => setOpenId(open?.item.id === item.id ? "" : item.id)}
          aria-expanded={open?.item.id === item.id}
          className={cn("flex min-h-11 w-full items-baseline gap-3.5 py-2 text-left", rank === 0 && "py-4", picked && "font-semibold")}
        >
          <span className="min-w-0 flex-1">
            <span className="relative inline-block max-w-full break-words">
              {nameOf(item)}
              {item.parsed_vintage && <span className="font-normal text-muted-foreground"> {item.parsed_vintage}</span>}
              {rank === 0 && <Loop className="-left-3.5 -top-2 h-[calc(100%+18px)] w-[calc(100%+30px)]" />}
              {rank > 0 && (
                <img src="/ink/under.svg" alt="" className="absolute -bottom-1.5 -left-1 h-2 w-[calc(100%+8px)] max-w-none" />
              )}
              {picked && <span className="sr-only">{t(rank === 0 ? "menu.results.firstPick" : "menu.results.otherPick")}</span>}
            </span>
            {item.parsed_producer && (
              <span className={cn("block text-[13px] font-normal text-muted-foreground", picked && "mt-2.5")}>{item.parsed_producer}</span>
            )}
            {s.diary && (
              <span className="mt-1.5 flex items-center gap-2 text-[13px] text-muted-foreground">
                {t("menu.results.youveHadThis")}
                <StarRating value={s.diary.rating ?? 0} size={13} />
              </span>
            )}
          </span>
          {price(item)}
        </button>
      </li>
    );
  };

  return (
    <div>
      {items.length > 0 && (
        <div className="text-[13px] text-muted-foreground">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="flex items-center gap-1.5">
              <label htmlFor="scan-currency">
                {!shownCurrency
                  ? t("menu.results.currencyUnknown")
                  : t("menu.results.currencyLabel", { context: scanBasis ?? undefined })}
              </label>
              <select
                id="scan-currency"
                value={shownCurrency ?? ""}
                disabled={currencyBusy}
                onChange={(e) => e.target.value && void onChangeCurrency(e.target.value)}
                className="h-11 bg-background text-base text-foreground"
              >
                {!shownCurrency && <option value="">?</option>}
                {[...new Set([...(shownCurrency ? [shownCurrency] : []), ...CURRENCY_OPTIONS])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </span>
            {scanBasis && (
              <button
                type="button"
                disabled={servingBusy}
                onClick={() => void onSwitchServing(scanBasis === "glass" ? "bottle" : "glass")}
                className="h-11 flex-none font-medium text-foreground underline underline-offset-4 disabled:opacity-50"
              >
                {scanBasis === "glass" ? t("menu.results.theseAreBottles") : t("menu.results.theseAreGlasses")}
              </button>
            )}
          </div>
          {!chosenCurrency && !readCurrency && derivedCurrency && country && (
            <p>{t("menu.results.currencyFromCountry", { country: countryName(country, t) })}</p>
          )}
        </div>
      )}

      <div aria-live="polite">
        {scoring && items.length > 0 && <p className="hand hand-xs mt-4">{t("menu.results.workingOut")}</p>}
        {failed && (
          <div className="mt-4 flex items-center gap-3 text-sm">
            <span>{failedMsg ?? t("menu.results.couldntScore")}</span>
            <Button size="sm" variant="outline" onClick={() => setReloadKey((k) => k + 1)}>
              {t("menu.results.retry")}
            </Button>
          </div>
        )}
        {askMood && moodChoices.length > 0 && (
          <div className="mt-5">
            <p className="hand hand-md">{t("menu.mood.title")}</p>
            <div className="mt-1.5">
              <InkChoice
                label={t("menu.mood.title")}
                value={mood ?? ""}
                onChange={(m) => {
                  setChosenMood(m === "" || m === mood ? null : m);
                  setOpenId(null);
                }}
                options={moodChoices.map((m) => ({ value: m, label: t(`menu.mood.${m}`) }))}
              />
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("menu.mood.hint", { count: Math.max(1, MIN_RATED_FOR_SUGGESTIONS - (ratedCount ?? 0)) })}
            </p>
          </div>
        )}
        {!scoring && !failed && enoughData && picks.length === 0 && fitting.length > 0 && (
          <p className="hand hand-xs mt-4">{t("menu.results.noPicks")}</p>
        )}
      </div>

      {guided && (
        <>
          <div className="mt-3 text-[15px]">
            {colours.length > 1 && !(askMood && moodChoices.length > 0) && (
              <InkChoice
                label={t("add.field.type")}
                value={colour}
                onChange={setColour}
                options={[
                  { value: "all", label: t("menu.results.long.anyColour") },
                  ...colours.map((c) => ({ value: c, label: wineTypeLabel(c) })),
                ]}
              />
            )}
            {limits.length > 0 && (
              <InkChoice
                label={t("add.field.price")}
                value={limit}
                onChange={setLimit}
                options={[
                  { value: "any", label: t("menu.results.long.anyPrice") },
                  ...limits.map((n) => ({
                    value: String(n),
                    label: t("menu.results.long.upTo", { price: formatMoney(n, shownCurrency) }),
                  })),
                ]}
              />
            )}
          </div>
          {picks.length > 0 && (
            <section className="mt-6">
              <h2 className="hand hand-sm mb-2">{t(mood ? "menu.mood.picks" : "menu.results.long.picks")}</h2>
              <ul>
                {picks.map((s) => (
                  <Fragment key={s.item.id}>
                    {line(s)}
                    {s.reason && (
                      <li className="hand -mt-1 mb-5 text-[1.0625rem] leading-snug">{sentence(s.reason)}</li>
                    )}
                  </Fragment>
                ))}
              </ul>
            </section>
          )}
          <h2 className="hand hand-sm mt-9">{t("menu.results.long.whole")}</h2>
          {long && (
          <label className="mt-2 flex h-12 items-center gap-2.5 border-b border-foreground">
            <Search size={17} strokeWidth={1.6} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              aria-label={t("menu.results.long.search")}
              placeholder={t("diary.searchShort")}
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
          </label>
          )}
          {listed.length === 0 && <p className="mt-4 text-muted-foreground">{t("menu.results.long.nothing")}</p>}
        </>
      )}

      {sections.map((section) => {
        if (!long) {
          return (
            <section key={section.key} className="mt-7">
              {section.title && <h2 className="mb-1 text-sm font-semibold">{section.title}</h2>}
              <ul>{section.items.map((s) => line(s, guided ? "full" : "line"))}</ul>
            </section>
          );
        }
        // Searching opens what it finds.
        const shown = words.length > 0 || unfolded.includes(section.key);
        const marked = section.items.filter((s) => picks.includes(s)).length;
        return (
          <section key={section.key} className="border-b border-border">
            <h3>
              <button
                type="button"
                aria-expanded={shown}
                onClick={() =>
                  setUnfolded((keys) =>
                    keys.includes(section.key) ? keys.filter((k) => k !== section.key) : [...keys, section.key],
                  )
                }
                className="flex min-h-12 w-full items-center gap-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1 break-words font-medium">{section.title || t("menu.results.theWineList")}</span>
                {marked > 0 && <span className="flex-none text-[13px] font-semibold">{t("menu.results.long.marked", { count: marked })}</span>}
                <span className="flex-none text-[13px] text-muted-foreground">{section.items.length}</span>
                <ChevronDown size={16} strokeWidth={1.6} aria-hidden className={cn("flex-none transition-transform", shown && "rotate-180")} />
              </button>
            </h3>
            {shown && <ul className="pb-3">{section.items.map((s) => line(s, "full"))}</ul>}
          </section>
        );
      })}

      {unreadable.length > 0 && (
        <section className="mt-10">
          <h2 className="hand hand-sm">{t("menu.results.couldntReadProperly")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{t("menu.results.notSavedHint")}</p>
          <ul>
            {unreadable.map((item) => {
              const draft = drafts[item.id] ?? {
                name: item.parsed_name ?? "",
                producer: item.parsed_producer ?? "",
              };
              return (
                <li key={item.id} className="border-b border-border py-4">
                  <p className="mb-2 text-[13px] text-muted-foreground">
                    {t("menu.results.readAs", { text: item.parsed_name ?? item.raw_text ?? "?" })}
                    {item.price != null ? `, ${formatMoney(item.price, currencyOf(item))}` : ""}
                  </p>
                  <div className="space-y-2">
                    <Input
                      value={draft.name}
                      onChange={(e) =>
                        setDrafts((d) => ({ ...d, [item.id]: { ...draft, name: e.target.value } }))
                      }
                      aria-label={t("menu.results.wineNamePlaceholder")}
                      placeholder={t("menu.results.wineNamePlaceholder")}
                    />
                    <Input
                      value={draft.producer}
                      onChange={(e) =>
                        setDrafts((d) => ({ ...d, [item.id]: { ...draft, producer: e.target.value } }))
                      }
                      aria-label={t("menu.results.producerPlaceholder")}
                      placeholder={t("menu.results.producerPlaceholder")}
                    />
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button disabled={busy === item.id} onClick={() => void onFix(item)}>
                      {t("menu.results.saveThisName")}
                    </Button>
                    <Button variant="outline" disabled={busy === item.id} onClick={() => void onDiscard(item)}>
                      <Trash2 size={14} /> {t("menu.results.discard")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {items.length === 0 && <p className="mt-6">{t("menu.results.noWinesFound")}</p>}

      {footer}

      {/* Room for the note, so the last lines can scroll clear of it. */}
      {open && <div className="h-72" aria-hidden="true" />}
      {open && (
        <WineNote
          s={open}
          price={price(open.item, true)}
          name={nameOf(open.item)}
          rank={picks.findIndex((p) => p.item.id === open.item.id)}
          picks={picks.length}
          busy={busy === open.item.id}
          done={done[open.item.id]}
          onNext={() => showPick((picks.findIndex((p) => p.item.id === open.item.id) + 1) % picks.length)}
          onClose={() => setOpenId("")}
          onOrdered={() => void onOrdered(open)}
          onWishlist={() => void onWishlist(open)}
        />
      )}
    </div>
  );
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The wine being looked at, held above the tab bar while the list scrolls behind it. */
function WineNote({
  s,
  name,
  price,
  rank,
  picks,
  busy,
  done,
  onNext,
  onClose,
  onOrdered,
  onWishlist,
}: {
  s: ScoredItem;
  name: string;
  price: ReactNode;
  /** its place among the suggestions, or -1 */
  rank: number;
  picks: number;
  busy: boolean;
  done?: "wishlist" | "tasted";
  onNext: () => void;
  onClose: () => void;
  onOrdered: () => void;
  onWishlist: () => void;
}) {
  const { t } = useTranslation();
  const facts = [
    s.item.parsed_producer,
    wineTypeLabel(s.wine_type),
    s.grapes.join(", "),
    ...Object.entries(s.item.attributes ?? {})
      .filter(([, v]) => v === true)
      .map(([k]) => t(`menu.results.attribute.${k}`, { defaultValue: k })),
  ].filter(Boolean);
  const reason = rank >= 0 && s.reason ? sentence(s.reason) : null;
  return (
    <aside
      aria-label={name}
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mx-auto max-h-[min(52vh,calc(100dvh-19rem))] max-w-md overflow-y-auto border-t border-border bg-background px-6 pb-4 pt-3"
    >
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 break-words pt-2 font-semibold leading-tight">
          {name}
          {s.item.parsed_vintage && <span className="font-normal text-muted-foreground"> {s.item.parsed_vintage}</span>}
        </p>
        <span className="pt-2">{price}</span>
        <button type="button" onClick={onClose} aria-label={t("menu.results.close")} className="-mr-3 grid h-11 w-11 flex-none place-items-center">
          <X size={18} strokeWidth={1.6} />
        </button>
      </div>
      {facts.length > 0 && <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{facts.join(", ")}</p>}
      {s.filled && (
        <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
          {t("menu.results.filledFromAppellation", {
            fields:
              s.filled.grapes && s.filled.wine_type
                ? t("menu.results.filledGrapesAndColour")
                : s.filled.grapes
                  ? t("menu.results.filledGrapes")
                  : t("menu.results.filledColour"),
            appellation: s.filled.appellation,
          })}
        </p>
      )}
      {reason && <p className="hand mt-3 text-[1.1875rem] leading-snug">{reason}</p>}
      {s.diary && (
        <div className="mt-3">
          <div className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
            <StarRating value={s.diary.rating ?? 0} size={16} />
            {formatDate(s.diary.tasted_on)}
          </div>
          {s.diary.notes && <p className="hand hand-xs mt-2 line-clamp-3 leading-snug">{s.diary.notes}</p>}
        </div>
      )}
      {done ? (
        <p className="mt-3 flex min-h-11 items-center font-medium">
          {done === "wishlist" ? t("menu.results.onWishlist") : t("menu.results.logged")}
        </p>
      ) : (
        <div className="mt-3 flex gap-2.5">
          <button type="button" disabled={busy} onClick={onOrdered} className="btn-ink h-12 flex-1 px-3 disabled:opacity-50">
            {t("menu.results.iOrderedThis")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onWishlist}
            className="h-12 flex-1 rounded-[3px] border-[1.5px] border-foreground px-3 font-semibold disabled:opacity-50"
          >
            {t("menu.results.addToWishlist")}
          </button>
        </div>
      )}
      {rank >= 0 && picks > 1 && (
        <button type="button" onClick={onNext} className="mt-1 flex h-11 w-full items-center justify-between text-sm">
          <span className="text-muted-foreground">{t("menu.results.pickOf", { rank: rank + 1, total: picks })}</span>
          <span className="font-medium underline underline-offset-4">
            {rank + 1 < picks ? t("menu.results.nextPick") : t("menu.results.backToFirst")}
          </span>
        </button>
      )}
    </aside>
  );
}
