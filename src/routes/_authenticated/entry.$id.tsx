import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { EditWine } from "@/components/diary/EditWine";
import { WineBook, WinePage } from "@/components/diary/WineBook";
import { ErrorState } from "@/components/ErrorState";
import { i18next } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { loadWine } from "@/lib/diary-entries";
import { formatMoney } from "@/lib/format";
import { recomputeTasteProfileSafely } from "@/lib/taste-profile";
import { useAsyncData } from "@/lib/use-async-data";

export const Route = createFileRoute("/_authenticated/entry/$id")({
  head: () => ({
    meta: [
      { title: i18next.t("entry.metaTitle") },
      { name: "description", content: i18next.t("entry.metaDescription") },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { edit?: true } => (s.edit ? { edit: true } : {}),
  component: EntryRoute,
});

/** A tasting opens as a page of the diary; a wine still to try is a loose page. */
function EntryRoute() {
  const { id } = Route.useParams();
  const { edit } = Route.useSearch();
  if (edit) return <EditWine key={id} id={id} />;
  return <WineBook id={id} fallback={<LoosePage key={id} id={id} />} />;
}

function LoosePage({ id }: { id: string }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data: wine, error, loading, reload } = useAsyncData("/entry/$id", () => loadWine(id), [id]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading) return <p className="late p-6 text-center text-muted-foreground">{t("common.loading")}</p>;
  if (error || !wine) return <ErrorState onRetry={reload} />;
  const waiting = wine.status === "interested" && !tried;
  const today = format(new Date(), "yyyy-MM-dd");

  async function markTried() {
    if (busy) return;
    setBusy(true);
    try {
      const { error: saveError } = await supabase.from("entries").update({ status: "tasted", tasted_on: today }).eq("id", id);
      if (saveError) throw saveError;
      setTried(true);
      toast.success(t("entry.toast.convertedToTasting"));
      if (user) recomputeTasteProfileSafely(user.id, "/entry/$id");
    } catch {
      toast.error(t("entry.book.notSaved"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative mx-auto min-h-[calc(100dvh-4rem)] max-w-md">
      <div className="absolute inset-x-3 top-2 flex items-center justify-between">
        <Link to={wine.status === "interested" ? "/wishlist" : "/diary"} className="grid h-11 place-items-center px-3 font-medium">
          {wine.status === "interested" ? t("lists.toTry") : t("entry.book.back")}
        </Link>
        <Link
          to="/entry/$id"
          params={{ id }}
          search={{ edit: true }}
          state={(prev) => ({ ...prev, fromBook: true })}
          className="grid h-11 place-items-center px-3 font-medium"
        >
          {t("common.edit")}
        </Link>
      </div>
      <WinePage
        key={waiting ? "waiting" : "tried"}
        entry={tried ? { ...wine, tasted_on: today } : wine}
        drawing="corkscrew"
        waiting={
          waiting ? (
            <>
              <button type="button" onClick={() => void markTried()} disabled={busy} className="btn-ink mt-7 w-full flex-none disabled:opacity-50">
                {t("entry.wishlistSection.triedItNow")}
              </button>
              {wine.price_paid != null && (
                <p className="mt-3.5 text-[13px] text-muted-foreground">
                  {[formatMoney(wine.price_paid, wine.price_currency), wine.place].filter(Boolean).join(", ")}
                </p>
              )}
            </>
          ) : undefined
        }
      />
    </div>
  );
}
