import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { StarRating } from "@/components/StarRating";
import { PastedPhoto } from "@/components/diary/PastedPhoto";
import { ShareWine } from "@/components/diary/ShareWine";
import { useAuth } from "@/lib/auth-context";
import { countryName } from "@/lib/country-name";
import { saveRating, useDiary, type DiaryEntry } from "@/lib/diary-entries";
import { isTypedByOther } from "@/lib/label-doubt";
import { wineTypeLabel } from "@/lib/wine-type";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const DRAWINGS = ["corkscrew", "table", "candle"] as const;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/**
 * One wine per page, turned by dragging or with the arrows. The address is the
 * only record of which page is open; `at` is where the paper is right now, so
 * 2.4 means page 2 is 40% turned.
 *
 * While the turn runs, pages are painted straight to the DOM: React renders
 * only the open page and its two neighbours, once per finished turn.
 */
export function WineBook({ id, fallback }: { id: string; fallback: ReactNode }) {
  const { t } = useTranslation();
  const { entries, loading } = useDiary();
  const index = entries ? entries.findIndex((e) => e.id === id) : -1;

  if (!entries && loading) {
    return <p className="late p-6 text-center text-muted-foreground">{t("common.loading")}</p>;
  }
  if (!entries || index < 0) {
    // A wine saved a moment ago may not be in the list kept from before.
    if (loading) return <p className="late p-6 text-center text-muted-foreground">{t("common.loading")}</p>;
    return <>{fallback}</>;
  }
  return <Book entries={entries} index={index} />;
}

type Drag = { x: number; y: number; at: number; on: boolean; t: number; last: number; v: number };

function Book({ entries, index }: { entries: DiaryEntry[]; index: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const fromSearch = useRouterState({
    select: (s) => !!(s.location.state as { fromSearch?: boolean }).fromSearch,
  });

  const book = useRef<HTMLDivElement>(null);
  const flap = useRef<SVGSVGElement>(null);
  const at = useRef(index);
  const lean = useRef(1);
  const raf = useRef(0);
  const drag = useRef<Drag | null>(null);
  const last = entries.length - 1;

  const paint = useCallback(() => {
    const el = book.current;
    const svg = flap.current;
    if (!el || !svg) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const p = clamp(at.current, 0, last);
    const k = Math.floor(p);
    const turned = p - k;
    el.querySelectorAll<HTMLElement>("[data-page]").forEach((page) => {
      const n = Number(page.dataset.page);
      page.style.visibility = n === k || (n === k + 1 && turned > 0) ? "visible" : "hidden";
      page.style.clipPath = "none";
    });
    if (turned === 0) {
      svg.style.display = "none";
      return;
    }
    // The fold is a line leaning with the finger; the turned part is its mirror image.
    const fold = W * (1 - turned);
    const tip = Math.sin(Math.PI * Math.min(1, turned * 1.05)) * W * 0.118 * lean.current;
    const a = [fold + tip, 0];
    const b = [fold - tip, H];
    const open = el.querySelector<HTMLElement>(`[data-page="${k}"]`);
    if (open) open.style.clipPath = `polygon(0 0, ${a[0]}px 0, ${b[0]}px ${H}px, 0 ${H}px)`;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const mirror = (x: number, y: number) => {
      const s = (x - a[0]) * ux + (y - a[1]) * uy;
      return [2 * (a[0] + s * ux) - x, 2 * (a[1] + s * uy) - y];
    };
    const pt = (q: number[]) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
    const mx = (a[0] + b[0]) / 2;
    const my = H / 2;
    const gradient = (name: string, x2: number, y2: number) => {
      const g = svg.querySelector(`#${name}`);
      g?.setAttribute("x1", String(mx));
      g?.setAttribute("y1", String(my));
      g?.setAttribute("x2", String(x2));
      g?.setAttribute("y2", String(y2));
    };
    const reach = clamp(W - fold, 24, 170);
    const shade = Math.min(70, 16 + (W - fold) * 0.4);
    gradient("page-back", mx - uy * reach, my + ux * reach);
    gradient("page-shade", mx + uy * shade, my - ux * shade);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg
      .querySelector("[data-flap]")
      ?.setAttribute("d", `M${pt(a)}L${pt(mirror(W, 0))}L${pt(mirror(W, H))}L${pt(b)}Z`);
    svg
      .querySelector("[data-shade]")
      ?.setAttribute("d", `M${pt(a)}L${pt([a[0] + 90, 0])}L${pt([b[0] + 90, H])}L${pt(b)}Z`);
    svg.style.display = "block";
  }, [last]);

  // A finished turn, a link, or a refreshed list: the open page is the address.
  useLayoutEffect(() => {
    if (!drag.current) at.current = index;
    paint();
  }, [index, entries, paint]);

  useEffect(() => {
    window.addEventListener("resize", paint);
    return () => {
      window.removeEventListener("resize", paint);
      cancelAnimationFrame(raf.current);
    };
  }, [paint]);

  const settle = useCallback(
    (to: number) => {
      const target = clamp(to, 0, last);
      cancelAnimationFrame(raf.current);
      const done = () => {
        at.current = target;
        paint();
        if (target !== index) {
          void navigate({
            to: "/entry/$id",
            params: { id: entries[target].id },
            search: {},
            state: (prev) => prev,
            replace: true,
            resetScroll: false,
          });
        }
      };
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
      const from = at.current;
      const start = performance.now();
      const ms = 260 + 300 * Math.min(1, Math.abs(target - from));
      const tick = (now: number) => {
        const u = Math.min(1, (now - start) / ms);
        if (u >= 1) return done();
        at.current = from + (target - from) * (1 - Math.pow(1 - u, 3));
        paint();
        raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    },
    [entries, index, last, navigate, paint],
  );

  const turn = useCallback(
    (step: number) => {
      lean.current = 1;
      settle(index + step);
    },
    [index, settle],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") turn(1);
      if (e.key === "ArrowLeft") turn(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turn]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || (e.target as Element).closest("a, button")) return;
    cancelAnimationFrame(raf.current);
    const box = e.currentTarget.getBoundingClientRect();
    lean.current = e.clientY - box.top > box.height / 2 ? 1 : -1;
    drag.current = {
      x: e.clientX, y: e.clientY, at: at.current, on: false, t: performance.now(), last: e.clientX, v: 0,
    };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.on) {
      // Wait until it is clearly sideways, so scrolling a long note still works.
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - d.y)) return;
      d.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const now = performance.now();
    d.v = (e.clientX - d.last) / Math.max(1, now - d.t);
    d.last = e.clientX;
    d.t = now;
    const width = e.currentTarget.clientWidth;
    at.current = clamp(d.at - dx / (width * 0.85), Math.max(0, index - 1), Math.min(last, index + 1));
    paint();
  }

  function onPointerEnd() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const moved = at.current - index;
    if (moved === 0) return;
    let target = index;
    if (moved > 0.32 || (moved > 0.03 && d.v < -0.35)) target = index + 1;
    if (moved < -0.32 || (moved < -0.03 && d.v > 0.35)) target = index - 1;
    settle(target);
  }

  const pages = [index - 1, index, index + 1].filter((n) => n >= 0 && n <= last);

  return (
    <div
      ref={book}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] top-0 mx-auto max-w-md cursor-grab touch-pan-y select-none overflow-hidden active:cursor-grabbing"
    >
      {pages.map((n) => (
        <article
          key={entries[n].id}
          data-page={n}
          inert={n !== index}
          style={{ zIndex: last - n + 1 }}
          className={cn("paper absolute inset-0 bg-background", n !== index && "invisible")}
        >
          <WinePage entry={entries[n]} drawing={DRAWINGS[n % DRAWINGS.length]} />
        </article>
      ))}
      <svg
        ref={flap}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible"
        style={{ zIndex: last + 2 }}
      >
        <defs>
          <linearGradient id="page-back" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#cfc9c3" />
            <stop offset=".1" stopColor="#fdfdfb" />
            <stop offset=".34" stopColor="#ebe7e2" />
            <stop offset="1" stopColor="#f6f5f1" />
          </linearGradient>
          <linearGradient id="page-shade" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#2b1217" stopOpacity=".3" />
            <stop offset="1" stopColor="#2b1217" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path data-shade fill="url(#page-shade)" />
        <path data-flap fill="url(#page-back)" style={{ filter: "drop-shadow(-5px 2px 9px rgba(43,18,23,.28))" }} />
      </svg>

      <div className="absolute inset-x-3 top-2 flex items-center justify-between" style={{ zIndex: last + 3 }}>
        <button
          type="button"
          onClick={() => (fromSearch ? router.history.back() : void navigate({ to: "/diary" }))}
          className="h-11 px-3 font-medium"
        >
          {fromSearch ? t("entry.book.backToSearch") : t("entry.book.back")}
        </button>
        <div className="flex items-center">
          <Link
            to="/entry/$id"
            params={{ id: entries[index].id }}
            search={{ edit: true }}
            state={(prev) => ({ ...prev, fromBook: true })}
            className="grid h-11 place-items-center px-2.5 font-medium"
          >
            {t("common.edit")}
          </Link>
          <Arrow back disabled={index === 0} label={t("entry.book.previous")} onClick={() => turn(-1)} />
          <Arrow disabled={index === last} label={t("entry.book.next")} onClick={() => turn(1)} />
        </div>
      </div>
    </div>
  );
}

function Arrow({ back, disabled, label, onClick }: { back?: boolean; disabled: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className="grid h-11 w-11 place-items-center disabled:opacity-30">
      <svg width="20" height="14" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path
          d={
            back
              ? "M19 7.3C13 6.5 8 6.8 1.5 7M7 1.5C5 3.8 3.500 5.500 1.500 7 3.800 8.600 5.600 10.400 7.200 12.600"
              : "M1 6.700C7 7.500 12 7.200 18.500 7M13 1.500C15 3.800 16.500 5.500 18.500 7 16.200 8.600 14.400 10.400 12.800 12.600"
          }
        />
      </svg>
    </button>
  );
}

/** `waiting` replaces the rating and the date on a wine that has not been tried yet. */
export function WinePage({ entry: e, drawing, waiting }: { entry: DiaryEntry; drawing: string; waiting?: ReactNode }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const vintage = e.vintage_row;
  const wine = vintage?.wine;
  const name = wine?.name ?? t("diary.untitled");
  const typedByOther = (field: string) => isTypedByOther(wine, field, user?.id);
  const area = [...new Set([wine?.appellation, wine?.region])].filter(Boolean);
  const facts = [
    { key: "producer", text: wine?.producer === name ? null : wine?.producer, marked: typedByOther("producer") },
    { key: "wine_type", text: wineTypeLabel(wine?.wine_type), marked: typedByOther("wine_type") },
    {
      key: "area",
      text: area.join(", "),
      marked: (!!wine?.appellation && typedByOther("appellation")) || (!!wine?.region && typedByOther("region")),
    },
    // The country follows from the area, so it needs no mark of its own.
    { key: "country", text: countryName(wine?.country, t), marked: false },
    { key: "grapes", text: wine?.grapes?.join(", "), marked: typedByOther("grapes") },
    { key: "vintage", text: vintage?.vintage, marked: typedByOther("vintage") },
  ].filter((f) => f.text);
  const company = e.company ? t("entry.book.with", { name: e.company }) : null;

  return (
    <div className="flex h-full flex-col overflow-y-auto px-6 pb-6 pt-[72px]">
      <div className="flex items-end gap-5">
        <div className="w-[52%] flex-none">
          <PastedPhoto id={e.id} src={e.display_photo} label={e.display_label} alt={t("entry.book.photoOf", { name })} eager />
        </div>
        <ul className="min-w-0 flex-1 space-y-2 text-sm leading-tight">
          {facts.map((f, i) => (
            <li key={f.key} className={cn("break-words", i === 0 && "font-semibold")}>
              {f.text}
              {f.marked && (
                <span title={t("entry.book.typedByOther")} className="hand hand-xs whitespace-nowrap font-normal text-primary">
                  <span aria-hidden="true">{String.fromCharCode(160)}?</span>
                  <span className="sr-only"> {t("entry.book.typedByOther")}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <h1 className={cn("hand mt-8 break-words text-balance text-primary", name.length > 24 ? "hand-md" : "hand-lg")}>{name}</h1>
      {!waiting && (
        <div className="flex flex-wrap items-end justify-between gap-x-3">
          <PageRating entry={e} />
          <ShareWine entry={e} name={name} />
        </div>
      )}
      {e.notes ? (
        <p className="hand hand-sm mt-5 whitespace-pre-wrap break-words">{e.notes}</p>
      ) : (
        <Link to="/entry/$id" params={{ id: e.id }} search={{ edit: true }} state={(prev) => ({ ...prev, fromBook: true })} className="hand hand-sm mt-3 self-start py-2 text-muted-foreground">
          {t("entry.book.addNote")}
        </Link>
      )}
      {waiting ?? (
        <p className="mt-3.5 text-[13px] text-muted-foreground">
          {[formatDate(e.tasted_on, { day: "numeric", month: "long", year: "numeric" }), e.place, company, e.price_paid != null ? formatMoney(e.price_paid, e.price_currency) : null].filter(Boolean).join(", ")}
        </p>
      )}
      <img src={`/ink/${drawing}.svg`} alt="" draggable={false} className="ml-auto mt-auto h-[122px] flex-none pt-5" />
    </div>
  );
}

/** The rating. A wine that has none yet asks for it, and can be corrected while the page is open. */
function PageRating({ entry }: { entry: DiaryEntry }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [asking] = useState(!entry.rating);
  const [rating, setRating] = useState(entry.rating ?? 0);
  if (!asking || !user) {
    return (
      <div className="mt-5">
        <StarRating value={entry.rating ?? 0} size={21} />
      </div>
    );
  }
  const rate = async (value: number) => {
    const before = rating;
    setRating(value);
    try {
      await saveRating(entry, value, user.id);
    } catch {
      setRating(before);
      toast.error(t("entry.book.notSaved"));
    }
  };
  return (
    <div className="mt-4">
      <p className="font-medium">{t("add.field.rating")}</p>
      <StarRating value={rating} size={24} onChange={(v) => void rate(v)} />
    </div>
  );
}
