import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAsyncData } from "@/lib/use-async-data";
import { ErrorState } from "@/components/ErrorState";
import { formatDate } from "@/lib/format";
import { i18next } from "@/i18n";
import { ListTabs } from "@/components/PageTabs";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  downloadCsv,
  exportMenuItemsCsv,
  listMenuScans,
  updateMenuScanContext,
  type MenuScanRow,
} from "@/lib/menu-match";

export const Route = createFileRoute("/_authenticated/menus")({
  head: () => ({
    meta: [
      { title: `${i18next.t("menus.title")} | Wine Diary` },
      {
        name: "description",
        content: i18next.t("menus.subtitle"),
      },
      { property: "og:title", content: i18next.t("menus.title") },
      { property: "og:description", content: i18next.t("menus.subtitle") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MenuHistoryPage,
});

function MenuHistoryPage() {
  const { t } = useTranslation();
  const {
    data: scans,
    error,
    loading,
    reload,
    setData: setScans,
  } = useAsyncData<Array<MenuScanRow & { item_count: number }>>("/menus", () => listMenuScans());
  const [exporting, setExporting] = useState(false);

  /** Own data only: RLS scopes the export to this user's scans. */
  async function onExport() {
    setExporting(true);
    try {
      const csv = await exportMenuItemsCsv();
      downloadCsv(`wine-diary-menu-prices-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    } catch (err) {
      console.error("Export failed", err);
      toast.error(t("menus.exportFailed"));
    } finally {
      setExporting(false);
    }
  }


  return (
    <div className="px-6 pb-8 pt-10">
      <ListTabs on="restaurant" />
      <h1 className="hand hand-lg text-primary">{t("menus.title")}</h1>

      {loading ? (
        <p className="late mt-6 text-muted-foreground">{t("common.loading")}</p>
      ) : error || scans === null ? (
        // A failed read must not read as "no lists yet".
        <ErrorState onRetry={reload} />
      ) : scans.length === 0 ? (
        <>
          <p className="mt-5 max-w-[300px]">{t("menus.emptyHint")}</p>
          <Link to="/menu" className="btn-ink mt-7">
            {t("menus.scanCta")}
          </Link>
          <img src="/ink/table.svg" alt="" className="mx-auto mt-12 w-[210px]" />
        </>
      ) : (
        <>
          <ul className="mt-6">
            {scans.map((s) => (
              <li key={s.id} className="border-b border-border">
                <Link to="/menu/$id" params={{ id: s.id }} className="flex min-h-16 items-baseline gap-4 py-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{s.restaurant_name ?? t("menus.unnamed")}</span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">
                      {[formatDate(s.scanned_at, { day: "numeric", month: "short", year: "numeric" }), s.city]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </span>
                  <span className="flex-none text-sm text-muted-foreground">{t("common.wineCount", { count: s.item_count })}</span>
                </Link>
                {!s.restaurant_name?.trim() && (
                  <AddPlace
                    scanId={s.id}
                    onSaved={(name) =>
                      setScans(
                        (list) =>
                          list?.map((x) => (x.id === s.id ? { ...x, restaurant_name: name } : x)) ??
                          list,
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void onExport()}
            className="mt-6 h-11 text-sm font-medium underline underline-offset-4 disabled:opacity-50"
          >
            {exporting ? t("menus.exportPreparing") : t("menus.export")}
          </button>
        </>
      )}
    </div>
  );
}

/** A quiet chip: the place can be added straight from the list, inline. */
function AddPlace({ scanId, onSaved }: { scanId: string; onSaved: (name: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await updateMenuScanContext(scanId, { restaurant_name: name.trim() });
      onSaved(name.trim());
    } catch (err) {
      toast.error(t("menus.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="-mt-3 h-11 text-sm underline underline-offset-4">
        {t("menus.addPlace")}
      </button>
    );
  }

  return (
    <div className="flex gap-2 pb-4">
      <Input
        value={name}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        placeholder={t("menus.placePlaceholder")}
        aria-label={t("menus.placePlaceholder")}
        className="h-11 bg-background"
      />
      <Button className="h-11" disabled={saving || !name.trim()} onClick={() => void save()}>
        {t("common.save")}
      </Button>
    </div>
  );
}
