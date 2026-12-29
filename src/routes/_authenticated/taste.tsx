import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { BigGlass } from "@/components/Ink";
import { ErrorState } from "@/components/ErrorState";
import { PastedPhoto } from "@/components/diary/PastedPhoto";
import { countryName } from "@/lib/country-name";
import { useDiary } from "@/lib/diary-entries";
import { formatNumber } from "@/lib/format";
import { MIN_RATED, tasteFromRatings, type RatedTaste } from "@/lib/taste-from-ratings";
import { cn } from "@/lib/utils";
import { i18next } from "@/i18n";

export const Route = createFileRoute("/_authenticated/taste")({
  head: () => ({
    meta: [
      { title: i18next.t("taste.metaTitle") },
      { name: "description", content: i18next.t("taste.metaDescription") },
      { property: "og:title", content: i18next.t("taste.title") },
      { property: "og:description", content: i18next.t("taste.metaDescription") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TastePage,
});

const oneDecimal = (n: number) => formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function TastePage() {
  const { t } = useTranslation();
  const { entries, error, reload } = useDiary();
  const taste = useMemo(() => (entries ? tasteFromRatings(entries) : null), [entries]);

  return (
    <div className="px-6 pb-9 pt-14">
      <h1 className="hand hand-xl text-primary">{t("taste.title")}</h1>
      {error ? (
        <ErrorState onRetry={reload} />
      ) : !taste ? (
        <p className="late mt-6 text-muted-foreground">{t("common.loading")}</p>
      ) : taste.rated < MIN_RATED ? (
        <NotYet rated={taste.rated} />
      ) : (
        <Picture taste={taste} />
      )}
    </div>
  );
}

function NotYet({ rated }: { rated: number }) {
  const { t } = useTranslation();
  return (
    <>
      <p className="hand hand-md mt-9">{t("taste.rateFive")}</p>
      <div className="mt-8 flex gap-2.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <BigGlass key={n} level={n <= rated ? 0.6 : 0} width={56} />
        ))}
      </div>
      <p className="mt-4 text-muted-foreground">{t("taste.ofFive", { count: rated, target: MIN_RATED })}</p>
      <Link to={rated ? "/diary" : "/add"} className="btn-ink mt-8">
        {rated ? t("taste.goRate") : t("diary.scanBottle")}
      </Link>
    </>
  );
}

function Heading({ title, hint }: { title: string; hint?: string }) {
  return (
    <>
      <h2 className="mt-11 font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
    </>
  );
}

function Picture({ taste }: { taste: RatedTaste }) {
  const { t } = useTranslation();
  const { most, best, pair } = taste;
  const wines = (count: number) => t("common.wineCount", { count });
  return (
    <>
      {most && (
        <p className="hand hand-sm mt-7">
          {!best || best === most
            ? t("taste.mostAndBest", { most: countryName(most, t), context: best ? "same" : "only" })
            : t("taste.mostNotBest", { most: countryName(most, t), best: countryName(best, t) })}
        </p>
      )}

      {taste.grapes.length > 0 && (
        <section>
          <Heading title={t("taste.glasses.title")} hint={t(taste.extremes ? "taste.glasses.extremes" : "taste.glasses.hint")} />
          <ul className="mt-5 grid grid-cols-4 gap-x-2.5 gap-y-7 max-[359px]:grid-cols-2">
            {taste.grapes.map((g) => (
              <li key={g.name}>
                <Link to="/search" search={{ q: g.name }} className="block text-center">
                  <span className="flex justify-center">
                    <BigGlass level={g.average / 5} width={70} />
                  </span>
                  <span className="hand hand-sm mt-2 block text-primary">{oneDecimal(g.average)}</span>
                  <span className="mt-1.5 block hyphens-auto break-words text-sm font-medium leading-tight">{g.name}</span>
                  <span className="mt-0.5 block text-[13px] text-muted-foreground">{wines(g.count)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {pair && (
        <section>
          <Heading title={t("taste.pair.title")} hint={t("taste.pair.hint", { grape: pair.grape })} />
          <div className="mt-5 grid grid-cols-2 items-end gap-[26px]">
            {pair.sides.map((s) => (
              <Link key={s.name} to="/search" search={{ q: `${s.name} ${pair.grape}` }} className="block">
                <PastedPhoto id={s.entry.id} src={s.entry.display_photo} label={s.entry.display_label} alt="" />
                <span className="hand hand-sm mt-4 block text-primary">{oneDecimal(s.average)}</span>
                <span className="mt-1.5 block font-medium leading-tight">{s.name}</span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">{wines(s.count)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {taste.countries.length > 0 && (
        <section>
          <Heading title={t("taste.places.title")} />
          <div className="mt-1.5 flex py-1.5 text-[13px] text-muted-foreground" aria-hidden="true">
            <span className="flex-1">{t("add.field.country")}</span>
            <span className="w-16 text-right">{t("taste.places.wines")}</span>
            <span className="w-[74px] text-right">{t("taste.places.average")}</span>
          </div>
          <ul>
            {taste.countries.map((c, i) => {
              const name = countryName(c.name, t);
              return (
                <li key={c.name} className="border-t border-border/70">
                  <Link
                    to="/search"
                    search={{ q: name }}
                    aria-label={t("taste.places.row", { name, count: c.count, average: oneDecimal(c.average) })}
                    className={cn("flex h-[46px] items-center", i === 0 && "font-semibold text-primary")}
                  >
                    <span className="flex-1">
                      <span className="relative">
                        {name}
                        {i === 0 && (
                          <img src="/ink/under.svg" alt="" className="absolute -bottom-2 -left-1 h-[7px] w-[calc(100%+8px)] max-w-none" />
                        )}
                      </span>
                    </span>
                    <span className="w-16 text-right">{c.count}</span>
                    <span className="w-[74px] text-right">{oneDecimal(c.average)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <p className="mt-6 text-[13px] text-muted-foreground">{t("taste.basedOn", { count: taste.rated })}</p>
    </>
  );
}
