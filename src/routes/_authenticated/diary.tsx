import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useRef, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { ErrorState } from "@/components/ErrorState";
import { StarRating } from "@/components/StarRating";
import { PastedPhoto } from "@/components/diary/PastedPhoto";
import { useDiary, wineSubtitle, type DiaryEntry } from "@/lib/diary-entries";
import { formatDate, formatMonth, toDate } from "@/lib/format";
import { holdPhoto } from "@/lib/held-photo";
import { MIN_RATED_FOR_SUGGESTIONS } from "@/lib/menu-recommend";
import { isYearSeason, yearInWine, yearOnShow } from "@/lib/year-in-wine";
import { i18next } from "@/i18n";

/** The page shows the latest pages of the diary; everything else is one tap away in search. */
const SHOWN = 30;

export const Route = createFileRoute("/_authenticated/diary")({
  head: () => ({
    meta: [
      { title: i18next.t("diary.metaTitle") },
      { name: "description", content: i18next.t("diary.metaDescription") },
      { property: "og:title", content: i18next.t("diary.metaOgTitle") },
      { property: "og:description", content: i18next.t("diary.metaOgDescription") },
    ],
  }),
  component: DiaryPage,
});

/** "July", or "July 2025" once it is not this year. */
function monthLabel(value: string): string {
  const d = toDate(value);
  if (!d) return "";
  return d.getFullYear() === new Date().getFullYear()
    ? formatMonth(d)
    : formatDate(d, { month: "long", year: "numeric" });
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function DiaryPage() {
  const { t } = useTranslation();
  const { entries, error, reload } = useDiary();

  const { months, wines, since, toRate } = useMemo(() => {
    const groups: Array<{ key: string; label: string; entries: DiaryEntry[] }> = [];
    const all = entries ?? [];
    for (const e of all.slice(0, SHOWN)) {
      const key = e.tasted_on.slice(0, 7);
      const group = groups.at(-1);
      if (group?.key === key) group.entries.push(e);
      else groups.push({ key, label: capital(monthLabel(e.tasted_on)), entries: [e] });
    }
    return {
      months: groups,
      wines: new Set(all.map((e) => e.vintage_row?.id ?? e.id)).size,
      toRate: MIN_RATED_FOR_SUGGESTIONS - all.filter((e) => (e.rating ?? 0) > 0).length,
      since: all.reduce((min, e) => (e.created_at < min ? e.created_at : min), all[0]?.created_at ?? ""),
    };
  }, [entries]);

  /** Only around New Year, and only with enough wines to fill the picture. */
  const year = useMemo(() => {
    const now = new Date();
    return entries && isYearSeason(now) ? (yearInWine(entries, yearOnShow(now))?.year ?? null) : null;
  }, [entries]);

  if (error) {
    return (
      <div className="px-6 pt-14">
        <DiaryTitle />
        <ErrorState onRetry={reload} />
      </div>
    );
  }
  if (!entries) {
    return (
      <div className="px-6 pt-14">
        <DiaryTitle />
        <p className="mt-4 text-muted-foreground">{t("diary.loading")}</p>
      </div>
    );
  }
  if (entries.length === 0) return <FirstPage />;

  return (
    <div className="pb-10">
      <header className="relative min-h-[196px] px-6 pt-14">
        <SettingsLink />
        <DiaryTitle />
        <p className="mt-3.5 text-muted-foreground">
          {t("diary.winesSince", { count: wines, month: monthLabel(since) })}
        </p>
        {toRate > 0 && (
          <p className="hand mt-3 max-w-[235px] pb-6 text-[1.0625rem] leading-snug text-primary">{t("diary.untilPicks", { count: toRate })}</p>
        )}
        <img src="/ink/candle.svg" alt="" className="absolute right-6 top-14 h-[140px] max-[359px]:top-[92px] max-[359px]:h-[96px]" />
      </header>

      <Link
        to="/search"
        className="mx-6 flex h-12 items-center gap-2.5 border-b border-foreground text-base text-muted-foreground"
      >
        <Search size={17} strokeWidth={1.6} className="text-foreground" aria-hidden />
        {t("diary.searchShort")}
      </Link>
      {year && (
        <Link to="/year" className="hand hand-sm mx-6 mt-5 inline-block py-2 text-primary underline decoration-1 underline-offset-8">
          {t("year.title", { year })}
        </Link>
      )}

      {months.map((m, i) => (
        <section key={m.key} className="px-6 pt-8">
          <h2 className="hand hand-md mb-3">{m.label}</h2>
          <div className="grid grid-cols-2 gap-x-[22px]">
            {[0, 1].map((side) => (
              <ul key={side} className={side ? "space-y-7 pt-8" : "space-y-7"}>
                {m.entries
                  .filter((_, n) => n % 2 === side)
                  .map((e, n) => (
                    <DiaryCard key={e.id} entry={e} eager={i === 0 && n < 2} />
                  ))}
              </ul>
            ))}
          </div>
        </section>
      ))}

      {(entries.length > SHOWN || wines > 1) && (
        <Link to="/search" className="hand hand-sm mx-6 mt-9 inline-block py-3 text-primary">
          {t("diary.allWines", { count: wines })}
        </Link>
      )}
    </div>
  );
}

function DiaryTitle() {
  const { t } = useTranslation();
  return <h1 className="hand hand-xl text-primary">{t("diary.title")}</h1>;
}

function SettingsLink() {
  const { t } = useTranslation();
  return (
    <Link to="/settings" className="absolute right-3 top-1.5 grid h-11 place-items-center px-3 text-sm text-muted-foreground">
      {t("nav.settings")}
    </Link>
  );
}

function DiaryCard({ entry: e, eager }: { entry: DiaryEntry; eager: boolean }) {
  const { t } = useTranslation();
  const name = e.vintage_row?.wine?.name ?? t("diary.untitled");
  const sub = wineSubtitle(e);
  return (
    <li className="min-w-0">
      <Link to="/entry/$id" params={{ id: e.id }} className="block">
        <PastedPhoto id={e.id} src={e.display_photo} label={e.display_label} alt="" eager={eager} />
        <span className="mt-3 block break-words font-semibold leading-tight">{name}</span>
        {sub && <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{sub}</span>}
        <span className="mt-1.5 block">
          <StarRating value={e.rating ?? 0} size={14} />
        </span>
      </Link>
    </li>
  );
}

/** What someone sees before their first wine. */
function FirstPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const onPicked = (e: ChangeEvent<HTMLInputElement>) => {
    const photo = e.target.files?.[0];
    e.target.value = "";
    if (!photo) return;
    holdPhoto(photo);
    void navigate({ to: "/add" });
  };
  return (
    <div className="relative px-6 pb-6 pt-14">
      <SettingsLink />
      <DiaryTitle />
      <div className="mt-11 flex h-[300px] items-end justify-between">
        <button
          type="button"
          onClick={() => camera.current?.click()}
          className="ml-1.5 flex h-[270px] w-[208px] -rotate-[2.5deg] items-center border-[1.5px] border-dashed border-ink-line px-6 text-left"
        >
          <span className="hand hand-md">{t("diary.firstWine")}</span>
        </button>
        <img src="/ink/candle.svg" alt="" className="h-[232px]" />
      </div>
      <p className="mt-8 max-w-[300px]">{t("diary.firstHint")}</p>
      <button type="button" onClick={() => camera.current?.click()} className="btn-ink mt-6 w-full">
        {t("diary.scanBottle")}
      </button>
      <p className="mt-7 max-w-[300px]">{t("diary.noBottle")}</p>
      <button type="button" onClick={() => library.current?.click()} className="h-11 font-medium underline underline-offset-4">
        {t("diary.usePhotos")}
      </button>
      <p className="mt-4 max-w-[300px]">{t("diary.atRestaurant")}</p>
      <Link to="/menu" className="inline-grid h-11 place-items-center font-medium underline underline-offset-4">
        {t("diary.scanList")}
      </Link>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPicked} />
      <input ref={library} type="file" accept="image/*" className="hidden" onChange={onPicked} />
    </div>
  );
}
