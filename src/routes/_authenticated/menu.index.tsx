import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Camera,
  Images,
  Loader2,
  X,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { compressImage } from "@/lib/image-compress";
import { readMenuPage } from "@/lib/read-menu.functions";
import type { JsonValue } from "@/lib/read-menu.functions";
import {
  saveMenuScan,
  appendMenuItems,
  deletePageItems,
  settleScanCurrency,
  updateMenuScanContext,
  MENU_SCAN_UPDATED,
} from "@/lib/menu-match";
import { pagePosition } from "@/lib/menu-parse";
import { runPool } from "@/lib/run-pool";
import { isQuotaBlock, quotaMessageKey } from "@/lib/ai-quota";
import { captureClientError } from "@/lib/sentry-browser";
import { errorFields, toError } from "@/lib/to-error";
import { readPhotoMeta, reverseGeocodeCity } from "@/lib/photo-meta";
import { Button } from "@/components/ui/button";
import { ListTabs } from "@/components/PageTabs";
import { withTimeout, TimeoutError } from "@/lib/with-timeout";
import { createStageTimer } from "@/lib/stage-timer";
import { i18next } from "@/i18n";
import { useTranslation } from "react-i18next";

export const Route = createFileRoute("/_authenticated/menu/")({
  head: () => ({
    meta: [
      { title: i18next.t("menu.scan.metaTitle") },
      {
        name: "description",
        content: i18next.t("menu.scan.metaDescription"),
      },
      { property: "og:title", content: i18next.t("menu.scan.metaOgTitle") },
      { property: "og:description", content: i18next.t("menu.scan.metaOgDescription") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MenuScanPage,
});

type Page = { file: File; preview: string };

type QueuedPage = { pageNumber: number; path: string };

/** A page that could not be read, kept so only those pages are retried. */
type FailedPage = QueuedPage & { error: string };

/** Everything one scan accumulates across its first run and any retries. */
type ScanJob = {
  scanId: string;
  total: number;
  /** what each page said about the venue: the lowest-numbered page wins */
  meta: Map<number, { restaurant: string | null; currency: string | null }>;
  raws: Map<number, JsonValue>;
  readOk: Set<number>;
  stored: number;
  skippedCount: number;
  skippedCategories: Set<string>;
  /** the currency an earlier run gave the scan, so a retry may still correct it */
  currencySet: string | null;
};

type ScanProgress = { finished: number; read: number; total: number; wines: number };

/**
 * A single page is never allowed to hold a whole list hostage. The server gives
 * up at 110 s, so its clearer error arrives before this one.
 */
const PAGE_TIMEOUT_MS = 120_000;
/** A long list is allowed to take minutes, but not forever. */
const SCAN_BUDGET_MS = 600_000;
/** Above this, the wait is long enough that the user is warned first. */
const LONG_SCAN_PAGES = 4;
/** Uploads and readings run this many at a time. */
const PARALLEL_PAGES = 3;
const UPLOAD_TIMEOUT_MS = 60_000;
const SAVE_TIMEOUT_MS = 30_000;

function MenuScanPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const readPage = useServerFn(readMenuPage);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  // Resolved once: re-reading the session after the long read can stall on the
  // auth refresh lock, which is what used to freeze the save step.
  const uidRef = useRef<string | null>(null);
  const jobRef = useRef<ScanJob | null>(null);
  // Reading carries on after the user leaves this screen ("See the wines read
  // so far"); what happens at the end depends on whether they are still here.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Read from the photo's GPS in the background: never asked for, never blocking.
  const placeRef = useRef<{ city: string | null; country: string | null; countryCode: string | null }>({
    city: null,
    country: null,
    countryCode: null,
  });
  const [pages, setPages] = useState<Page[]>([]);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [warned, setWarned] = useState(false);
  const [scanId, setScanId] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [failedPages, setFailedPages] = useState<FailedPage[]>([]);
  const [pagesRead, setPagesRead] = useState<{ read: number; total: number } | null>(null);

  function addFiles(files: FileList | null) {
    if (!files) return;
    const chosen = Array.from(files).slice(0, 8 - pages.length);
    setPages((p) => [
      ...p,
      ...chosen.map((file) => ({ file, preview: URL.createObjectURL(file) })),
    ]);
    if (chosen[0]) void prefillPlace(chosen[0]);
  }

  /** City/country from the photo's GPS, only when the user opted in. */
  async function prefillPlace(file: File) {
    if (placeRef.current.city || placeRef.current.country) return;
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user?.id;
      if (!uid) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("gps_lookup_enabled")
        .eq("id", uid)
        .maybeSingle();
      if (!profile?.gps_lookup_enabled) return;
      const meta = await readPhotoMeta(file);
      if (!meta.gps) return;
      const place = await reverseGeocodeCity(meta.gps.lat, meta.gps.lon);
      placeRef.current = {
        city: place.city ?? null,
        country: place.country ?? null,
        countryCode: place.countryCode ?? null,
      };
    } catch {
      // A missing location is never a reason to block a scan.
    }
  }

  /**
   * Upload the pages (three at a time), create the scan row, then read the
   * pages (three at a time) and save each page's wines the moment it comes
   * back. Giving up half way through, or a page that will not read, never
   * costs the pages already read.
   */
  async function onRead() {
    if (!pages.length || reading) return;
    if (pages.length > LONG_SCAN_PAGES && !warned) {
      setWarned(true);
      return;
    }
    const mark = createStageTimer("menu-scan");
    setReading(true);
    setFailure(null);
    setFailedPages([]);
    setPagesRead(null);
    setScanProgress(null);
    setSavedCount(0);
    jobRef.current = null;

    let job: ScanJob | null = null;
    let queue: QueuedPage[] = [];
    try {
      const { data: userRes } = await withTimeout(
        supabase.auth.getUser(),
        20_000,
        t("menu.scan.errors.confirmSignIn"),
      );
      const uid = userRes.user!.id;
      uidRef.current = uid;
      mark("user resolved");

      const paths = new Array<string>(pages.length);
      let uploaded = 0;
      setProgress(t("menu.scan.progress.uploading", { current: 1, total: pages.length }));
      await runPool(pages, PARALLEL_PAGES, async (p, i) => {
        const compressed = await compressImage(p.file);
        const path = `${uid}/${crypto.randomUUID()}.jpg`;
        const up = await withTimeout(
          supabase.storage.from("wine-photos").upload(path, compressed, { contentType: "image/jpeg" }),
          UPLOAD_TIMEOUT_MS,
          t("menu.scan.errors.couldNotStart"),
        );
        if (up.error) throw up.error;
        paths[i] = path;
        uploaded++;
        setProgress(
          t("menu.scan.progress.uploading", {
            current: Math.min(uploaded + 1, pages.length),
            total: pages.length,
          }),
        );
      });
      mark("uploads complete", { pages: paths.length });

      // The scan row exists before the first page is read, so every page can be
      // stored the moment it comes back.
      setProgress(t("menu.scan.progress.preparing"));
      const { scan } = await withTimeout(
        saveMenuScan({
          userId: uid,
          photoPath: paths[0] ?? null,
          restaurantName: null,
          raw: { pages: [] } as unknown,
          items: [],
          currency: null,
          city: placeRef.current.city,
          country: placeRef.current.country,
          countryCode: placeRef.current.countryCode,
          onStage: mark,
        }),
        20_000,
        t("menu.scan.errors.couldNotStart"),
      );
      setScanId(scan.id);
      job = {
        scanId: scan.id,
        total: paths.length,
        meta: new Map(),
        raws: new Map(),
        readOk: new Set(),
        stored: 0,
        skippedCount: 0,
        skippedCategories: new Set(),
        currencySet: null,
      };
      jobRef.current = job;
      queue = paths.map((path, i) => ({ pageNumber: i + 1, path }));
    } catch (e) {
      const message = e instanceof Error ? e.message : t("menu.scan.errors.couldNotReadList");
      setFailure(message);
      toast.error(message);
    } finally {
      // readPages owns the spinner from here on; without a job there is no read.
      if (!job) {
        setReading(false);
        setProgress(null);
      }
    }
    if (job) await readPages(job, queue, mark, false);
  }

  /**
   * Read the given pages, three at a time, saving each page's wines as it
   * lands. Used both for the first run and for retrying only the pages that
   * failed. It keeps going if the user leaves this screen.
   */
  async function readPages(
    job: ScanJob,
    queue: QueuedPage[],
    mark: (stage: string, extra?: Record<string, unknown>) => void,
    isRetry: boolean,
  ) {
    setReading(true);
    setProgress(null);
    const deadline = Date.now() + SCAN_BUDGET_MS;
    const failures: FailedPage[] = [];
    let finished = job.total - queue.length;
    let salvagedPages = 0;
    // Once the daily limit answers, asking again for the other pages is pointless.
    let quotaStop: string | null = null;
    let crashed = false;
    const publish = () =>
      setScanProgress({ finished, read: job.readOk.size, total: job.total, wines: job.stored });
    publish();

    try {
      await runPool(queue, PARALLEL_PAGES, async (page) => {
        try {
          if (quotaStop) {
            failures.push({ ...page, error: quotaStop });
            return;
          }
          if (Date.now() > deadline) {
            failures.push({
              ...page,
              error: t("menu.scan.errors.pageTimeout", { number: page.pageNumber }),
            });
            return;
          }
          const res = await readMenuPageSafe(page.pageNumber, page.path);
          if (!res.ok) {
            if (res.quotaBlocked) quotaStop = res.error;
            failures.push({ ...page, error: res.error });
            return;
          }

          // Saved the moment it returns: this is the whole point.
          try {
            const added = await withTimeout(
              (async () => {
                if (isRetry) await deletePageItems(job.scanId, page.pageNumber);
                return appendMenuItems({
                  scanId: job.scanId,
                  items: res.items,
                  // The page's own currency; lines without one get the scan's at the end.
                  currency: res.currency,
                  positionOffset: pagePosition(page.pageNumber),
                });
              })(),
              SAVE_TIMEOUT_MS,
              t("menu.scan.errors.couldNotSaveList"),
            );
            job.stored += added;
            job.readOk.add(page.pageNumber);
            job.raws.set(page.pageNumber, res.raw);
            job.meta.set(page.pageNumber, {
              restaurant: res.restaurant_name,
              currency: res.currency,
            });
            job.skippedCount += res.skipped_count;
            for (const c of res.skipped_categories) job.skippedCategories.add(c);
            if (res.salvaged) salvagedPages++;
            setSavedCount(job.stored);
            mark("page saved", { page: page.pageNumber, stored: job.stored });
            if (!mountedRef.current) announceScanUpdate(job.scanId);
          } catch (err) {
            failures.push({
              ...page,
              error: err instanceof Error ? err.message : t("menu.scan.errors.couldNotSaveList"),
            });
          }
        } finally {
          finished++;
          publish();
        }
      });

      // Restaurant and currency come from the lowest-numbered page that has them.
      const byPage = [...job.meta.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
      const restaurant = byPage.map((m) => m.restaurant?.trim()).find(Boolean) ?? null;
      const currency = byPage.map((m) => m.currency).find(Boolean) ?? null;

      // Lines saved without a currency take the scan's. Bookkeeping: it must
      // never stop the user reaching the results, but it must not vanish either.
      try {
        const settled = await withTimeout(
          settleScanCurrency(job.scanId, currency, job.currencySet),
          15_000,
          "Settling the list currency took too long",
        );
        if (currency && settled === currency) job.currencySet = currency;
      } catch (e) {
        captureClientError(toError(e), { area: "menu-scan.currency", ...errorFields(e) });
      }

      void updateMenuScanContext(job.scanId, {
        ...(restaurant ? { restaurant_name: restaurant } : {}),
        raw_response: {
          pages: [...job.raws.entries()].sort((a, b) => a[0] - b[0]).map(([, raw]) => raw),
        },
        skipped_count: job.skippedCount,
        skipped_categories: [...job.skippedCategories],
      }).catch((e: unknown) => {
        captureClientError(toError(e), { area: "menu-scan.context", ...errorFields(e) });
      });

      if (salvagedPages > 0) {
        toast.warning(t("menu.scan.toasts.salvagedPage", { count: job.stored }));
      }
    } catch (e) {
      crashed = true;
      const message = e instanceof Error ? e.message : t("menu.scan.errors.couldNotReadList");
      setFailure(message);
      toast.error(message);
    } finally {
      failures.sort((a, b) => a.pageNumber - b.pageNumber);
      setFailedPages(failures);
      setPagesRead({ read: job.readOk.size, total: job.total });
      setReading(false);
      setProgress(null);
      setScanProgress(null);
    }

    if (!mountedRef.current) {
      // The user went ahead to the wines read so far: refresh that screen, and
      // if pages failed, say so there with the same retry.
      announceScanUpdate(job.scanId);
      if (failures.length) {
        toast.error([...new Set(failures.map((f) => f.error))].join(" "), {
          duration: Infinity,
          action: {
            label: t("menu.scan.partial.retryFailed", { count: failures.length }),
            onClick: () => void readPages(job, failures, createStageTimer("menu-scan-retry"), true),
          },
        });
      }
      return;
    }
    if (!failures.length && !crashed) goToResults(job.scanId, mark);
  }

  /** Tell an open results screen that this scan has more wines now. */
  function announceScanUpdate(id: string) {
    window.dispatchEvent(new CustomEvent(MENU_SCAN_UPDATED, { detail: { scanId: id } }));
  }

  /** Re-read only the pages that failed, into the same scan. */
  async function retryFailedPages() {
    const job = jobRef.current;
    if (!job || !failedPages.length || reading) return;
    setFailure(null);
    await readPages(job, failedPages, createStageTimer("menu-scan-retry"), true);
  }

  /**
   * Open the results while the other pages are still being read. A plain
   * in-app navigation: the reading keeps running, and no hard navigation
   * fallback here, because reloading the page is the one thing that stops it.
   */
  function seeWinesSoFar() {
    if (!scanId) return;
    void navigate({ to: "/menu/$id", params: { id: scanId } });
  }

  /**
   * The protected-route gate re-checks the session before the results screen
   * renders. If that check stalls the router never moves, so a hard navigation
   * takes over rather than leaving the user watching a spinner.
   */
  function goToResults(id: string, mark: (stage: string) => void) {
    const path = `/menu/${id}`;
    // Cleared unconditionally: a spinner left true would cover whatever renders next.
    setReading(false);
    setProgress(null);
    void navigate({ to: "/menu/$id", params: { id } });
    mark("navigate requested");
    setTimeout(() => {
      if (!window.location.pathname.endsWith(path)) {
        mark("router stalled — hard navigation");
        window.location.assign(path);
      } else {
        mark("navigated");
      }
    }, 1500);
  }

  /** Never let a page failure escape as a swallowed exception. */
  async function readMenuPageSafe(pageNumber: number, path: string) {
    const failed = (error: string, quotaBlocked = false) => ({
      ok: false as const,
      error,
      quotaBlocked,
    });
    try {
      const res = await withTimeout(
        readPage({ data: { photoPath: path, pageNumber } }),
        PAGE_TIMEOUT_MS,
        t("menu.scan.errors.pageTimeout", { number: pageNumber }),
      );
      if (res.ok) return res;
      if (isQuotaBlock(res.code)) {
        return failed(t(quotaMessageKey(res.code, "menu_page") ?? "quota.global"), true);
      }
      // The limit could not be checked, so the page was not read: an ordinary retry.
      if (res.code === "quota_check_failed") {
        return failed(t("menu.scan.errors.pageUnreadable", { number: pageNumber }));
      }
      return failed(res.error);
    } catch (e) {
      return failed(
        e instanceof TimeoutError || (e as { name?: string } | null)?.name === "TimeoutError"
          ? t("menu.scan.errors.pageTimeout", { number: pageNumber })
          : e instanceof Error
            ? t("menu.scan.errors.pageError", { number: pageNumber, message: e.message })
            : t("menu.scan.errors.pageUnreadable", { number: pageNumber }),
      );
    }
  }

  /** Clear everything so a new list can be scanned; the old scan stays as it is. */
  function startOver() {
    for (const p of pages) URL.revokeObjectURL(p.preview);
    setPages([]);
    setScanId(null);
    setFailedPages([]);
    setPagesRead(null);
    setScanProgress(null);
    setSavedCount(0);
    setFailure(null);
    jobRef.current = null;
  }

  const busy = reading;
  const finishedWithFailures = !!pagesRead && failedPages.length > 0;

  return (
    <div className="px-6 pb-8 pt-10">
      <ListTabs on="restaurant">
        <Link to="/menus" className="grid h-11 place-items-center text-sm text-muted-foreground">
          {t("menu.scan.pastScans")}
        </Link>
      </ListTabs>

      <header className="mb-6">
        <h1 className="hand hand-lg text-primary">{t("lists.whatToOrder")}</h1>
        <p className="mt-3.5 max-w-[300px] text-muted-foreground">{t("menu.scan.subtitle")}</p>
      </header>

      {pages.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 mb-5">
          {pages.map((p, i) => (
            <li
              key={p.preview}
              className="relative aspect-[3/4] overflow-hidden border-[5px] border-foreground bg-parchment"
            >
              <img
                src={p.preview}
                alt={t("menu.scan.pageAlt", { number: i + 1 })}
                className="h-full w-full object-cover"
              />
              {!busy && (
                <button
                  type="button"
                  onClick={() => setPages((ps) => ps.filter((_, k) => k !== i))}
                  aria-label={t("menu.scan.removePage", { number: i + 1 })}
                  className="absolute top-1 right-1 rounded-full bg-background/90 p-1 text-foreground"
                >
                  <X size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {pages.length === 0 ? (
        <>
          <button type="button" className="btn-ink w-full" onClick={() => cameraRef.current?.click()}>
            {t("menu.scan.takePhoto")}
          </button>
          <button type="button" className="mt-1 h-11 w-full font-medium" onClick={() => galleryRef.current?.click()}>
            {t("menu.scan.choosePhotos")}
          </button>
        </>
      ) : (
        !busy &&
        !finishedWithFailures &&
        pages.length < 8 && (
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" onClick={() => cameraRef.current?.click()}>
              <Camera size={16} /> {t("menu.scan.addPhoto")}
            </Button>
            <Button variant="outline" onClick={() => galleryRef.current?.click()}>
              <Images size={16} /> {t("menu.scan.choosePhotos")}
            </Button>
          </div>
        )
      )}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => addFiles(e.target.files)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => addFiles(e.target.files)}
      />

      {/* Long lists take minutes; the user is told before, not during. */}
      {warned && !busy && pages.length > LONG_SCAN_PAGES && !pagesRead && (
        <div className="mt-6 border-y border-border py-4">
          <p className="text-sm text-foreground">
            {t("menu.scan.longScanWarning", { count: pages.length })}
          </p>
          <p className="text-xs text-muted-foreground mt-1">{t("menu.scan.longScanHint")}</p>
        </div>
      )}

      {failure && (
        <div className="mt-6 border-y border-destructive/50 py-4">
          <p className="flex gap-2 text-sm text-foreground">
            <AlertTriangle size={16} className="mt-0.5 flex-shrink-0 text-destructive" />
            <span>{failure}</span>
          </p>
        </div>
      )}

      {/* Some pages read, some did not: keep what we have, retry only the rest. */}
      {!busy && pagesRead && failedPages.length > 0 && (
        <div className="mt-6 border-y border-border py-4">
          <p className="text-sm text-foreground">
            {t("menu.scan.partial.summary", { read: pagesRead.read, total: pagesRead.total })}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {t("menu.scan.partial.hint", { count: failedPages.length })}
          </p>
          {[...new Set(failedPages.map((f) => f.error))].map((reason) => (
            <p key={reason} className="text-xs text-muted-foreground mt-1">
              {reason}
            </p>
          ))}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void retryFailedPages()}>
              <RotateCcw size={14} /> {t("menu.scan.partial.retryFailed", { count: failedPages.length })}
            </Button>
            {scanId && savedCount > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => goToResults(scanId, createStageTimer("menu-scan"))}
              >
                {t("menu.scan.partial.seeWhatWasRead", { count: savedCount })}
              </Button>
            )}
          </div>
        </div>
      )}

      {finishedWithFailures && !busy ? (
        <Button variant="ghost" className="w-full mt-6" onClick={startOver}>
          {t("menu.scan.startOver")}
        </Button>
      ) : pages.length > 0 && (
      <Button className="mt-6 h-[3.25rem] w-full text-base" disabled={busy} onClick={onRead}>
        {reading ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            {progress ?? t("menu.scan.progress.readingList")}
          </>
        ) : (
          <>
            {warned && pages.length > LONG_SCAN_PAGES && !pagesRead
              ? t("menu.scan.startAnyway", { count: pages.length })
              : pages.length > 1
                ? t("menu.scan.readListPages", { count: pages.length })
                : t("menu.scan.readList")}
          </>
        )}
      </Button>
      )}

      {reading && scanProgress && (
        <div className="mt-4">
          <p id="menu-scan-progress" className="text-center text-sm text-foreground" aria-live="polite">
            {t("menu.scan.progress.pagesRead", {
              done: scanProgress.read,
              total: scanProgress.total,
              count: scanProgress.wines,
            })}
          </p>
          <div
            role="progressbar"
            aria-labelledby="menu-scan-progress"
            aria-valuemin={0}
            aria-valuemax={scanProgress.total}
            aria-valuenow={scanProgress.finished}
            className="mt-2 h-1.5 w-full overflow-hidden bg-muted"
          >
            <div
              className="h-full bg-primary transition-[width] duration-300"
              style={{ width: `${(scanProgress.finished / Math.max(1, scanProgress.total)) * 100}%` }}
            />
          </div>
          {/* A page is saved and others are still being read: no need to wait. */}
          {scanId && scanProgress.read > 0 && scanProgress.finished < scanProgress.total && (
            <Button variant="outline" className="mt-4 w-full" onClick={seeWinesSoFar}>
              {t("menu.scan.seeSoFar")}
            </Button>
          )}
        </div>
      )}

      {reading && pages.length > 1 && (
        <p className="text-xs text-muted-foreground mt-3 text-center">
          {t("menu.scan.keepOpen")}
        </p>
      )}

      {!pages.length && <img src="/ink/table.svg" alt="" className="mx-auto mt-9 w-[210px]" />}
      <p className="mt-5 text-center text-[13px] text-muted-foreground">{t("menu.scan.footnote")}</p>
    </div>
  );
}
