import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useAsyncData } from "@/lib/use-async-data";
import { ErrorState } from "@/components/ErrorState";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { getSignedPhotoUrls } from "@/lib/wine-photo";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StarRating } from "@/components/StarRating";
import { Wine, Search, ScrollText, ChevronRight } from "lucide-react";
import { formatDateShort } from "@/lib/format";
import { wineTypeOptions } from "@/lib/wine-type";
import { countryName } from "@/lib/country-name";
import { i18next } from "@/i18n";

type Entry = {
  id: string;
  created_at: string;
  photo_url: string | null;
  rating: number | null;
  tasted_on: string;
  place: string | null;
  company: string | null;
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
    } | null;
  } | null;
  display_photo: string | null;
};

type SortBy = "tasted" | "created" | "rating";

function foldSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function descending(a: string, b: string): number {
  return a === b ? 0 : a < b ? 1 : -1;
}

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

function DiaryPage() {
  const { t } = useTranslation();
  
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [minRating, setMinRating] = useState<string>("0");
  const [sortBy, setSortBy] = useState<SortBy>("tasted");

  const { data: entries, error, loading, reload } = useAsyncData("/diary", async () => {
    // Wishlist items (status 'interested') never appear in the diary.
    const { data, error: readError } = await supabase
      .from("entries")
      .select(
        "id, created_at, photo_url, rating, tasted_on, place, company, vintage_row:wine_vintages(id, vintage, wine:wines(id, name, producer, appellation, region, country, wine_type, grapes))",
      )
      .eq("status", "tasted")
      .order("created_at", { ascending: false });
    if (readError) throw readError;
    const rows = (data ?? []) as unknown as Entry[];
    // Only the diarist's own photo: catalogue labels may belong to someone else.
    const refs = rows.map((e) => e.photo_url ?? null);
    const signed = await getSignedPhotoUrls(refs);
    rows.forEach((e, i) => { e.display_photo = signed[i]; });
    return rows;
  });


  const filtered = useMemo(() => {
    if (!entries) return null;
    const queryWords = foldSearch(q).trim().split(/\s+/).filter(Boolean);
    const rows = entries.filter((e) => {
      const wine = e.vintage_row?.wine;
      if (typeFilter !== "all" && wine?.wine_type !== typeFilter) return false;
      if (Number(minRating) > 0 && (e.rating ?? 0) < Number(minRating)) return false;
      if (queryWords.length) {
        const country = wine?.country ?? "";
        const hay = foldSearch([
          wine?.name,
          wine?.producer,
          wine?.appellation,
          wine?.region,
          country,
          countryName(country, t),
          ...(wine?.grapes ?? []),
          e.place,
        ].filter(Boolean).join(" "));
        if (!queryWords.every((word) => hay.includes(word))) return false;
      }
      return true;
    });
    return rows.sort((a, b) => {
      if (sortBy === "created") return descending(a.created_at, b.created_at);
      if (sortBy === "rating") {
        const ratingDiff = (b.rating ?? -1) - (a.rating ?? -1);
        return ratingDiff || descending(a.tasted_on, b.tasted_on);
      }
      return descending(a.tasted_on, b.tasted_on) || descending(a.created_at, b.created_at);
    });
  }, [entries, q, typeFilter, minRating, sortBy, t]);

  return (
    <div className="px-5 pt-8 pb-8">
      <header className="mb-6">
        <h1 className="text-4xl font-serif text-primary">{t("diary.title")}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t("diary.subtitle")}</p>
      </header>

      <Link
        to="/menu"
        className="mb-5 flex items-center gap-3 rounded-sm border border-dashed border-primary/40 bg-parchment px-4 py-4 hover:border-primary/60"
      >
        <ScrollText size={20} className="text-primary shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{t("diary.scanMenu")}</span>
          <span className="block text-xs text-muted-foreground">
            {t("diary.scanMenuHint")}
          </span>
        </span>
        <ChevronRight size={16} className="text-muted-foreground shrink-0" />
      </Link>

      <div className="space-y-2 mb-5">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("diary.searchPlaceholder")}
            className="pl-9 bg-card"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-0 flex-1 basis-32">
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="bg-card"><SelectValue placeholder={t("diary.allTypes")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("diary.allTypes")}</SelectItem>
                {wineTypeOptions().map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 flex-1 basis-32">
            <Select value={minRating} onValueChange={setMinRating}>
              <SelectTrigger className="bg-card"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="0">{t("diary.anyRating")}</SelectItem>
                <SelectItem value="3">{t("diary.ratingAtLeast", { count: 3 })}</SelectItem>
                <SelectItem value="4">{t("diary.ratingAtLeast", { count: 4 })}</SelectItem>
                <SelectItem value="5">{t("diary.ratingOnly", { count: 5 })}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 flex-1 basis-32">
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortBy)}>
              <SelectTrigger aria-label={t("diary.sortBy")} className="bg-card"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tasted">{t("diary.sort.tasted")}</SelectItem>
                <SelectItem value="created">{t("diary.sort.created")}</SelectItem>
                <SelectItem value="rating">{t("diary.sort.rating")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="text-center text-muted-foreground py-16 text-sm">{t("diary.loading")}</p>
      ) : error || filtered === null ? (
        <ErrorState onRetry={reload} />
      ) : filtered.length === 0 ? (
        <EmptyDiary hasEntries={(entries?.length ?? 0) > 0} />
      ) : (
        <ul className="space-y-3">
          {filtered.map((e) => (
            <li key={e.id}>
              <Link
                to="/entry/$id"
                params={{ id: e.id }}
                className="journal-entry block bg-card p-4 border border-border hover:border-primary/40 transition-colors"
              >
                <div className="flex gap-3">
                  <div className="h-20 w-16 flex-shrink-0 rounded-sm border border-border bg-parchment overflow-hidden flex items-center justify-center">
                    {e.display_photo ? (
                      <img
                        src={e.display_photo}
                        alt={e.vintage_row?.wine?.name ?? t("diary.wineAltFallback")}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Wine className="text-primary/40" size={24} />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-serif text-lg leading-tight text-foreground truncate">
                      {e.vintage_row?.wine?.name ?? t("diary.untitled")}{" "}
                      {e.vintage_row?.vintage && (
                        <span className="text-muted-foreground text-sm font-sans">· {e.vintage_row.vintage}</span>
                      )}

                    </h3>
                    {e.vintage_row?.wine?.producer && (
                      <p className="text-sm text-muted-foreground truncate">{e.vintage_row.wine.producer}</p>
                    )}
                    <div className="mt-1.5">
                      <StarRating value={e.rating ?? 0} size={14} />
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 truncate">
                      {[e.place, formatDateShort(e.tasted_on)].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EmptyDiary({ hasEntries }: { hasEntries: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="text-center py-16 px-4">
      <div className="mx-auto h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center mb-4 text-primary">
        <Wine size={30} />
      </div>
      <h2 className="text-2xl font-serif text-foreground">
        {hasEntries ? t("diary.emptyFiltered") : t("diary.emptyTitle")}
      </h2>
      <p className="text-sm text-muted-foreground mt-2 max-w-xs mx-auto">
        {hasEntries
          ? t("diary.emptyFilteredHint")
          : t("diary.emptyHint")}
      </p>
    </div>
  );
}
