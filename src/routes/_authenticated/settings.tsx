import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { clearAllAddDrafts } from "@/lib/add-draft";
import { clearBatch } from "@/lib/bulk-save";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { InkChoice } from "@/components/PageTabs";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { i18next } from "@/i18n";
import { LANGUAGES } from "@/i18n/locales";
import { useLanguage } from "@/lib/language";
import { useAsyncData } from "@/lib/use-async-data";
import { ErrorState } from "@/components/ErrorState";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { buildDiaryCsv, downloadCsv } from "@/lib/export-diary";
import { deleteAccount } from "@/lib/account.functions";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: i18next.t("settings.metaTitle") },
      { name: "description", content: i18next.t("settings.metaDescription") },
      { property: "og:title", content: i18next.t("settings.title") },
      { property: "og:description", content: i18next.t("settings.metaDescription") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [gpsLookup, setGpsLookup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const runDeleteAccount = useServerFn(deleteAccount);

  // Until the real settings are read, saving is blocked: overwriting the
  // user's own values with defaults would be worse than showing an error.
  const { error: loadError, loading, reload } = useAsyncData("/settings", async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error) throw error;
    if (!data.user) throw new Error("No session");
    setEmail(data.user.email ?? "");
    const { data: p, error: profileErr } = await supabase
      .from("profiles")
      .select("display_name, gps_lookup_enabled")
      .eq("id", data.user.id)
      .maybeSingle();
    if (profileErr) throw profileErr;
    setDisplayName(p?.display_name ?? "");
    setGpsLookup(!!p?.gps_lookup_enabled);
    return true;
  });

  const blocked = loading || !!loadError;

  async function save() {
    if (blocked) return;
    setSaving(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("No session");
      const { error } = await supabase.from("profiles").upsert({
        id: data.user.id,
        display_name: displayName || null,
        gps_lookup_enabled: gpsLookup,
      });
      if (error) throw error;
      toast.success(t("settings.saved"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("errorState.body"));
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    // No unsaved wine is left behind on this device.
    clearAllAddDrafts(window.localStorage);
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  }

  async function exportDiary() {
    setExporting(true);
    try {
      const csv = await buildDiaryCsv();
      if (!csv.includes("\n")) {
        toast.info(t("settings.exportEmpty"));
        return;
      }
      downloadCsv(`wine-diary-${new Date().toISOString().slice(0, 10)}.csv`, csv);
      toast.success(t("settings.exportDone"));
    } catch {
      toast.error(t("settings.exportFailed"));
    } finally {
      setExporting(false);
    }
  }

  async function removeAccount() {
    const confirmationWord = t("settings.deleteConfirmWord");
    if (deleteText !== confirmationWord) return;
    setDeleting(true);
    try {
      // Read before the account goes: its unsaved bulk batch goes with it.
      const { data: who } = await supabase.auth.getSession();
      const uid = who.session?.user.id ?? null;
      const result = await runDeleteAccount();
      if (!result.ok) throw new Error(result.error);
      toast.success(t("settings.deleteDone"));
      clearAllAddDrafts(window.localStorage);
      if (uid) clearBatch(window.localStorage, uid);
      await supabase.auth.signOut();
      navigate({ to: "/auth" });
    } catch {
      toast.error(t("settings.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="px-6 pb-8 pt-8">
      <Link to="/diary" className="inline-flex h-11 items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft size={16} strokeWidth={1.6} /> {t("nav.diary")}
      </Link>
      <h1 className="hand hand-lg mt-3 text-primary">{t("settings.title")}</h1>

      <section className="mt-8 space-y-6">
        <div className="space-y-1.5">
          <Label htmlFor="settings-name">{t("settings.displayName")}</Label>
          <Input id="settings-name" autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{t("settings.email")}</p>
          <p className="break-words text-muted-foreground">{email}</p>
        </div>
        <div>
          <p className="text-sm font-medium">{t("settings.language")}</p>
          <InkChoice
            label={t("settings.language")}
            value={language}
            onChange={setLanguage}
            options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
          />
        </div>
        <div className="flex items-start justify-between gap-6">
          <div className="space-y-1">
            <Label htmlFor="settings-gps">{t("settings.gpsTitle")}</Label>
            <p className="text-sm text-muted-foreground">{t("settings.gpsHint")}</p>
          </div>
          <Switch id="settings-gps" checked={gpsLookup} onCheckedChange={setGpsLookup} />
        </div>
        {/* Saving defaults over the user's real settings is worse than not saving. */}
        {loadError && (
          <div>
            <p className="text-sm text-destructive">{t("errorState.settingsBlocked")}</p>
            <ErrorState onRetry={reload} className="py-6" />
          </div>
        )}
        <button type="button" className="btn-ink px-9 disabled:opacity-50" onClick={() => void save()} disabled={saving || blocked}>
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </section>

      <section className="mt-9 border-t border-border pt-7">
        <h2 className="font-semibold">{t("settings.exportTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("settings.exportHint")}</p>
        <Button variant="outline" className="mt-4" disabled={exporting} onClick={() => void exportDiary()}>
          {exporting ? t("settings.exportPreparing") : t("settings.exportButton")}
        </Button>
      </section>

      <section className="mt-9 border-t border-border pt-7">
        <h2 className="font-semibold">{t("settings.deleteTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("settings.deleteHint")}</p>
        <AlertDialog onOpenChange={(open) => !open && setDeleteText("")}>
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="mt-4 text-destructive hover:text-destructive">
              {t("settings.deleteButton")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="hand hand-sm text-primary">{t("settings.deleteDialogTitle")}</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-3 text-left">
                  <p>{t("settings.deleteDialogBody")}</p>
                  <p>{t("settings.deleteKeeps")}</p>
                  <p>{t("settings.deletePhotos")}</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-2">
              <Label htmlFor="delete-confirmation">
                {t("settings.deleteTypePrompt", { word: t("settings.deleteConfirmWord") })}
              </Label>
              <Input
                id="delete-confirmation"
                value={deleteText}
                onChange={(event) => setDeleteText(event.target.value)}
                placeholder={t("settings.deletePlaceholder", {
                  word: t("settings.deleteConfirmWord"),
                })}
                autoComplete="off"
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>{t("settings.deleteCancel")}</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleting || deleteText !== t("settings.deleteConfirmWord")}
                onClick={(event) => {
                  event.preventDefault();
                  void removeAccount();
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleting ? t("settings.deleteWorking") : t("settings.deleteConfirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>

      <button
        onClick={signOut}
        className="mt-9 h-12 w-full border-y border-border font-medium"
      >
        {t("settings.signOut")}
      </button>

      <p className="mt-8 text-center text-sm text-muted-foreground">
        {t("settings.footer")}{" "}
        <Link to="/privacy" className="underline underline-offset-4 hover:text-foreground">
          {t("settings.privacyLink")}
        </Link>
      </p>
    </div>
  );
}
