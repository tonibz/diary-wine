import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/ErrorState";
import { i18next } from "@/i18n";
import { countryName } from "@/lib/country-name";
import { useDiary } from "@/lib/diary-entries";
import { captureClientError } from "@/lib/sentry-browser";
import { toError } from "@/lib/to-error";
import { drawYearCard } from "@/lib/year-card";
import { MOST, picksFor, yearInWine, yearOnShow } from "@/lib/year-in-wine";

export const Route = createFileRoute("/_authenticated/year")({
  head: () => ({ meta: [{ title: i18next.t("year.metaTitle") }] }),
  component: YearPage,
});

/** The year as one picture to send to somebody. It is made on the phone and goes nowhere by itself. */
function YearPage() {
  const { t, i18n } = useTranslation();
  const { entries, error, reload } = useDiary();
  const [turn, setTurn] = useState(0);
  const [card, setCard] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const year = yearOnShow(new Date());
  const data = useMemo(() => (entries ? yearInWine(entries, year) : null), [entries, year]);

  useEffect(() => {
    if (!data) return;
    let gone = false;
    let url = "";
    setFailed(false);
    drawYearCard({
      title: [t("year.card.title1", { year }), t("year.card.title2")],
      lines: [
        t("year.card.wines", { count: data.wines }),
        data.country && t("year.card.country", { country: countryName(data.country, t) }),
        data.grape && t("year.card.grape", { grape: data.grape }),
      ].filter((line): line is string => !!line),
      wines: picksFor(data.pictures, turn),
    })
      .then((blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setCard({ file: new File([blob], `wine-diary-${year}.jpg`, { type: "image/jpeg" }), url });
      })
      .catch((e) => {
        if (gone) return;
        captureClientError(toError(e), { area: "year-card" });
        setFailed(true);
      });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [data, turn, year, t, i18n.resolvedLanguage]);

  const canShare = !!card && typeof navigator.canShare === "function" && navigator.canShare({ files: [card.file] });
  const share = () => {
    // Closing the share sheet is not a failure, and there is nothing to say about it.
    if (card) void navigator.share({ files: [card.file] }).catch(() => {});
  };

  return (
    <div className="px-6 pb-10 pt-3">
      <Link to="/diary" className="-ml-2 inline-grid h-11 place-items-center px-2 text-muted-foreground">
        {t("nav.diary")}
      </Link>
      <h1 className="hand hand-lg mt-2 text-primary">{t("year.title", { year })}</h1>
      {error || failed ? (
        <ErrorState onRetry={failed ? () => setTurn((n) => n + 1) : reload} />
      ) : entries && !data ? (
        <p className="mt-4 text-muted-foreground">{t("year.tooFew")}</p>
      ) : (
        <>
          <div className="mx-auto mt-5 aspect-[9/16] w-[74%] bg-muted shadow-pasted">
            {card && <img src={card.url} alt={t("year.alt", { year })} className="h-full w-full" />}
          </div>
          {card && (
            <div className="mt-6">
              {canShare ? (
                <button type="button" onClick={share} className="btn-ink w-full">
                  {t("year.share")}
                </button>
              ) : (
                <a href={card.url} download={card.file.name} className="btn-ink w-full">
                  {t("year.save")}
                </a>
              )}
              {data && data.pictures.length > MOST && (
                <button type="button" onClick={() => setTurn((n) => n + 1)} className="mt-1 h-11 w-full font-medium">
                  {t("year.others")}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
