import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ErrorState } from "@/components/ErrorState";
import { TickBox } from "@/components/Ink";
import { ListTabs } from "@/components/PageTabs";
import { StarRating } from "@/components/StarRating";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { countryName } from "@/lib/country-name";
import { formatMoney } from "@/lib/format";
import { recomputeTasteProfileSafely } from "@/lib/taste-profile";
import { useAsyncData } from "@/lib/use-async-data";
import { cn } from "@/lib/utils";
import { getSignedPhotoUrls } from "@/lib/wine-photo";
import { i18next } from "@/i18n";

export const Route = createFileRoute("/_authenticated/wishlist")({
  head: () => ({
    meta: [
      { title: i18next.t("wishlist.metaTitle") },
      { name: "description", content: i18next.t("wishlist.metaDescription") },
      { property: "og:title", content: i18next.t("wishlist.metaOgTitle") },
      { property: "og:description", content: i18next.t("wishlist.metaOgDescription") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WishlistPage,
});

type Item = {
  id: string;
  photo_url: string | null;
  notes: string | null;
  tasted_on: string;
  price_paid: number | null;
  price_currency: string | null;
  vintage_row: {
    vintage: number | null;
    wine: {
      name: string;
      producer: string | null;
      region: string | null;
      country: string | null;
    } | null;
  } | null;
  display_photo?: string | null;
};

function WishlistPage() {
  const { t } = useTranslation();
  const { data: items, error, loading, reload } = useAsyncData("/wishlist", async () => {
    const { data, error: readError } = await supabase
      .from("entries")
      .select(
        "id, photo_url, notes, tasted_on, price_paid, price_currency, vintage_row:wine_vintages(vintage, wine:wines(name, producer, region, country))",
      )
      .eq("status", "interested")
      .order("created_at", { ascending: false });
    if (readError) throw readError;
    const rows = (data ?? []) as unknown as Item[];
    const signed = await getSignedPhotoUrls(rows.map((r) => r.photo_url ?? null));
    rows.forEach((r, i) => {
      r.display_photo = signed[i];
    });
    return rows;
  });

  return (
    <div className="px-6 pb-8 pt-10">
      <ListTabs on="try" />
      <h1 className="hand hand-lg text-primary">{t("lists.toTry")}</h1>
      {loading ? (
        <p className="late mt-6 text-muted-foreground">{t("common.loading")}</p>
      ) : error || !items ? (
        <ErrorState onRetry={reload} />
      ) : (
        <>
          {items.length ? (
            <ul className="mt-5">
              {items.map((it) => (
                <TryLine key={it.id} item={it} />
              ))}
            </ul>
          ) : (
            <p className="mt-6 max-w-[290px]">{t("wishlist.emptyHint")}</p>
          )}
          <Link to="/add" search={{ later: true }} className="btn-ink mt-6">
            {t("wishlist.add")}
          </Link>
        </>
      )}
    </div>
  );
}

/**
 * Ticking a wine moves it to the diary straight away, so leaving without a
 * rating loses nothing. It stays on this page, crossed out, until the next visit.
 */
function TryLine({ item }: { item: Item }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [done, setDone] = useState(false);
  const [rating, setRating] = useState(0);
  const [busy, setBusy] = useState(false);
  const wine = item.vintage_row?.wine;
  const name = wine?.name ?? t("common.untitled");

  async function save(patch: Record<string, unknown>, apply: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("entries").update(patch as never).eq("id", item.id);
      if (error) throw error;
      apply();
      if (user) recomputeTasteProfileSafely(user.id, "/wishlist");
    } catch {
      toast.error(t("entry.book.notSaved"));
    } finally {
      setBusy(false);
    }
  }

  const toggle = () =>
    save(
      done
        ? { status: "interested", rating: null, tasted_on: item.tasted_on }
        : { status: "tasted", rating: null, tasted_on: format(new Date(), "yyyy-MM-dd") },
      () => {
        setDone(!done);
        setRating(0);
      },
    );

  const facts = [
    wine?.producer === wine?.name ? null : wine?.producer,
    item.vintage_row?.vintage,
    wine?.region ?? countryName(wine?.country, t),
    item.price_paid != null ? formatMoney(item.price_paid, item.price_currency) : null,
  ].filter(Boolean);

  return (
    <li className="flex gap-2 border-b border-border/70 pb-3 pt-3.5">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={done}
        aria-label={t("wishlist.tick", { name })}
        className="-ml-2.5 -mt-1 h-11 w-11 flex-none"
      >
        <TickBox done={done} />
      </button>
      <div className="min-w-0 flex-1">
        <span className="hand hand-sm block break-words">
          <span className={cn(done && "crossed-out text-muted-foreground")}>{name}</span>
        </span>
        <span className="mt-1 block text-[13px] leading-snug text-muted-foreground">{facts.join(", ")}</span>
        {done ? (
          <>
            <span className="mt-2 block font-medium" aria-live="polite">
              {rating ? t("wishlist.inDiary") : t("wishlist.ask")}
            </span>
            <StarRating value={rating} size={24} onChange={(v) => void save({ rating: v || null }, () => setRating(v))} />
          </>
        ) : (
          item.notes && <span className="mt-1 line-clamp-3 block leading-snug">{item.notes}</span>
        )}
      </div>
      <Link to="/entry/$id" params={{ id: item.id }} state={(prev) => ({ ...prev, fromTry: true })} aria-label={t("wishlist.open", { name })} className="flex-none self-start">
        {item.display_photo ? (
          <img src={item.display_photo} alt="" loading="lazy" className="h-[78px] w-[60px] bg-muted object-cover shadow-pasted" />
        ) : (
          <span className="grid h-[78px] w-[60px] place-items-center">
            <img src="/ink/bottle-line.svg" alt="" className="h-[70px]" />
          </span>
        )}
      </Link>
    </li>
  );
}
