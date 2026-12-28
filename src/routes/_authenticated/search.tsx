import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { ErrorState } from "@/components/ErrorState";
import { StarRating } from "@/components/StarRating";
import { searchWines, useDiary, wineSubtitle } from "@/lib/diary-entries";
import { cn } from "@/lib/utils";
import { WINE_TYPES, wineTypeLabel, type WineType } from "@/lib/wine-type";
import { i18next } from "@/i18n";

const PAGE = 40;

type SearchParams = { q?: string; type?: WineType; good?: true; sort?: "newest" };

export const Route = createFileRoute("/_authenticated/search")({
  // Everything lives in the address, so coming back from a wine keeps the list as it was.
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s.q === "string" || typeof s.q === "number" ? { q: String(s.q) } : {}),
    ...(WINE_TYPES.includes(s.type as WineType) ? { type: s.type as WineType } : {}),
    ...(s.good ? { good: true as const } : {}),
    ...(s.sort === "newest" ? { sort: "newest" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: i18next.t("search.metaTitle") },
      { name: "description", content: i18next.t("search.metaDescription") },
    ],
  }),
  component: SearchPage,
});

function SearchPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = Route.useSearch();
  const [q, setQ] = useState(params.q ?? "");
  const [shown, setShown] = useState(PAGE);
  const { entries, error, reload } = useDiary();

  function update(next: SearchParams) {
    setShown(PAGE);
    void navigate({ to: "/search", search: next, replace: true, resetScroll: false });
  }

  function keepText() {
    const text = q.trim();
    if (text === (params.q ?? "")) return;
    const { q: _old, ...rest } = params;
    void navigate({ to: "/search", search: text ? { ...rest, q: text } : rest, replace: true, resetScroll: false });
  }

  // The field answers at once; the address follows shortly after.
  useEffect(() => {
    if (q.trim() === (params.q ?? "")) return;
    const id = setTimeout(keepText, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, params]);

  const best = params.sort !== "newest";
  const hits = useMemo(
    () => (entries ? searchWines(entries, { q, type: params.type, good: params.good, best }, t) : null),
    [entries, q, params.type, params.good, best, t],
  );

  // Red and white always; the others once there is one in the diary.
  const kinds = useMemo(() => {
    const drunk = new Set(entries?.map((e) => e.vintage_row?.wine?.wine_type));
    return WINE_TYPES.filter((k) => k === "red" || k === "white" || k === params.type || drunk.has(k));
  }, [entries, params.type]);

  const filters = [
    ...kinds.map((k) => ({
      key: k as string,
      label: wineTypeLabel(k),
      on: params.type === k,
      go: () => update({ ...params, type: params.type === k ? undefined : k }),
    })),
    { key: "good", label: t("search.good"), on: !!params.good, go: () => update({ ...params, good: params.good ? undefined : true }) },
  ];

  return (
    <div>
      <div className="sticky top-0 z-20 border-b border-border bg-background px-6 pt-4">
        <div className="flex items-center gap-3.5">
          <label className="flex h-12 min-w-0 flex-1 items-center gap-2.5 border-b border-foreground">
            <Search size={17} strokeWidth={1.6} aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setShown(PAGE);
                window.scrollTo({ top: 0 });
              }}
              autoFocus={!params.q}
              autoComplete="off"
              aria-label={t("search.label")}
              placeholder={t("diary.searchShort")}
              className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted-foreground"
            />
          </label>
          <Link to="/diary" className="grid h-11 place-items-center font-medium">
            {t("common.done")}
          </Link>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={f.go}
              aria-pressed={f.on}
              className={cn("relative h-11", f.on && "font-semibold text-primary")}
            >
              {f.label}
              {f.on && <img src="/ink/under.svg" alt="" className="absolute -inset-x-0.5 bottom-1.5 h-[7px] w-[calc(100%+4px)] max-w-none" />}
            </button>
          ))}
        </div>
      </div>

      <div className="px-6 pb-8">
        {error ? (
          <ErrorState onRetry={reload} />
        ) : !hits ? (
          <p className="pt-6 text-muted-foreground">{t("diary.loading")}</p>
        ) : (
          <>
            <div className="flex items-center justify-between pb-1 pt-4">
              <h1 className="hand hand-md text-primary" aria-live="polite">
                {hits.length ? t("search.found", { count: hits.length }) : t("search.nothing")}
              </h1>
              {hits.length > 1 && (
                <button
                  type="button"
                  onClick={() => update({ ...params, sort: best ? "newest" : undefined })}
                  className="h-11 flex-none text-sm underline underline-offset-4"
                >
                  {best ? t("search.best") : t("search.newest")}
                </button>
              )}
            </div>
            {hits.length === 0 && <p className="mt-2 max-w-[280px]">{t("search.nothingHint")}</p>}
            <ul onPointerDownCapture={keepText}>
              {hits.slice(0, shown).map(({ entry: e, times }) => (
                <li key={e.id} className="border-b border-border/70">
                  <Link
                    to="/entry/$id"
                    params={{ id: e.id }}
                    state={(prev) => ({ ...prev, fromSearch: true })}
                    className="flex min-h-20 items-center gap-3.5 py-2"
                  >
                    {e.display_photo ? (
                      <img src={e.display_photo} alt="" loading="lazy" decoding="async" className="h-[62px] w-[50px] flex-none bg-muted object-cover shadow-pasted" />
                    ) : (
                      <span className="grid h-[62px] w-[50px] flex-none place-items-center">
                        <img src="/ink/bottle-line.svg" alt="" className="h-[54px]" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold leading-tight">
                        {e.vintage_row?.wine?.name ?? t("diary.untitled")}
                      </span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">
                        {[wineSubtitle(e, true), times > 1 ? t("search.times", { count: times }) : ""].filter(Boolean).join(", ")}
                      </span>
                    </span>
                    <span className="flex-none">
                      <StarRating value={e.rating ?? 0} size={13} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {hits.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className="block h-14 w-full text-center font-medium">
                {t("search.more")}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
