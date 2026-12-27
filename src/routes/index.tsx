import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";
import { Camera, Eye, Sparkles, Star, UtensilsCrossed } from "lucide-react";

import { AuthProvider, useAuth } from "@/lib/auth-context";
import { AuthLoading } from "@/components/AuthLoading";
import { LandingBottlePhoto } from "@/components/landing/LandingBottlePhoto";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language";
import { LANDING_GATE_SCRIPT, LANDING_WAIT_ATTR, shouldHoldLandingNow } from "@/lib/landing-gate";

const TITLE = "Wine Diary: remember every wine you loved";
const DESCRIPTION =
  "Photograph a bottle and get its details. Photograph a wine list and get what to order, based on your own taste.";
const URL = "https://diary.wine/";

/**
 * OAuth and magic links land here, so this route must never redirect before
 * the session in the URL has been read. It waits, then routes: signed-in
 * visitors go to the diary, everyone else stays on the public landing page.
 * Nothing here ever sends a visitor to /auth.
 */
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: URL },
    ],
    links: [{ rel: "canonical", href: URL }],
  }),
  component: () => (
    <AuthProvider>
      <Home />
    </AuthProvider>
  ),
});

function releaseLanding() {
  document.documentElement.removeAttribute(LANDING_WAIT_ATTR);
}

/**
 * The landing is always in the HTML (server-rendered, in English). Whether it
 * is visible is decided by one attribute on <html>, set before first paint by
 * the inline script, so server and client markup are identical and a
 * signed-in visitor sees the loader instead of a flash of the landing.
 */
function Home() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  // Client-side navigation to "/" does not run the inline script; apply the
  // same rule here. On a full page load this only repeats what it did.
  useLayoutEffect(() => {
    if (shouldHoldLandingNow()) document.documentElement.setAttribute(LANDING_WAIT_ATTR, "");
    return releaseLanding;
  }, []);

  useEffect(() => {
    if (loading) return;
    if (user) {
      navigate({ to: "/diary", replace: true });
      return;
    }
    // Session read finished and there is none (or it was invalid).
    releaseLanding();
  }, [loading, user, navigate]);

  // Never leave a visitor on the loader: after 5 s show the landing anyway.
  useEffect(() => {
    const id = window.setTimeout(releaseLanding, 5000);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LANDING_GATE_SCRIPT }} />
      <div className="landing-wait-loader">
        <AuthLoading label={t("common.oneMoment")} />
      </div>
      <div className="landing-wait-content">
        <LandingPage />
      </div>
    </>
  );
}

const SHELL = "mx-auto w-full max-w-[1100px] px-5 sm:px-8";
const EYEBROW = "text-xs font-medium uppercase tracking-[0.14em]";

function Cta({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${className}`}>
      <Button asChild size="lg" className="h-12 px-7 text-base">
        <Link to="/auth" search={{ mode: "signup" }}>
          {t("landing.cta")}
        </Link>
      </Button>
      <span className="text-sm text-muted-foreground">{t("landing.freeToStart")}</span>
    </div>
  );
}

function Pill({ kind, delay }: { kind: "read" | "deduced"; delay: number }) {
  const { t } = useTranslation();
  const Icon = kind === "read" ? Eye : Sparkles;
  return (
    <span
      style={{ "--landing-delay": `${delay}ms` } as React.CSSProperties}
      className={`landing-reveal inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
        kind === "read"
          ? "border border-primary bg-primary text-primary-foreground"
          : "border border-dashed border-primary/60 bg-transparent text-primary"
      }`}
    >
      <Icon size={13} aria-hidden />
      {t(`landing.example.${kind}`)}
    </span>
  );
}

function LabelExample() {
  const { t } = useTranslation();
  // Producer, appellation, grape and wine names are never translated.
  const rows = [
    { label: t("landing.example.producer"), value: "R. López de Heredia", kind: "read" },
    { label: t("landing.example.appellation"), value: "Rioja", kind: "read" },
    { label: t("landing.example.vintage"), value: "2004", kind: "read" },
    { label: t("landing.example.type"), value: t("landing.example.typeValue"), kind: "deduced" },
    { label: t("landing.example.grape"), value: "Tempranillo", kind: "deduced" },
  ] as const;

  return (
    <figure className="min-w-0">
      <div className="paper-grain rounded-3xl border border-border bg-parchment p-4 sm:p-6">
        <p className={`${EYEBROW} mb-4 text-muted-foreground`}>{t("landing.example.label")}</p>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] sm:items-center sm:gap-6">
          <LandingBottlePhoto alt={t("landing.example.photoAlt")} className="mx-auto w-40 bg-card sm:w-full" />
          <div className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-notebook">
            <p className="font-serif text-3xl leading-tight text-foreground">Viña Bosconia</p>
            <dl className="mt-3">
              {rows.map((row, i) => (
                <div
                  key={row.label}
                  style={{ "--landing-delay": `${i * 250}ms` } as React.CSSProperties}
                  className="landing-reveal border-t border-border py-2.5"
                >
                  <dt className="text-xs text-muted-foreground">{row.label}</dt>
                  <dd className="mt-0.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                    <span className="min-w-0 text-[15px] font-medium text-foreground">{row.value}</span>
                    <Pill kind={row.kind} delay={i * 250 + 150} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-sm leading-relaxed text-muted-foreground">
        {t("landing.example.caption")}
      </figcaption>
    </figure>
  );
}

function DimRow({ width }: { width: string }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <span className={`h-2 rounded-full bg-wine-night-foreground/20 ${width}`} />
      <span className="h-2 w-8 shrink-0 rounded-full bg-wine-night-foreground/20" />
    </div>
  );
}

function WineListExample() {
  const { t } = useTranslation();
  return (
    <div className="min-w-0">
      <p className={`${EYEBROW} mb-4 text-wine-night-foreground/75`}>{t("landing.example.label")}</p>
      <div className="rounded-2xl border border-wine-night-foreground/15 px-5 py-3">
        <div aria-hidden>
          <DimRow width="w-3/5" />
          <DimRow width="w-2/5" />
          <DimRow width="w-1/2" />
        </div>
        <div className="-mx-2 my-2 rounded-xl bg-card p-4 text-card-foreground shadow-notebook sm:-mx-3 sm:p-5">
          <p className="font-serif text-2xl leading-tight">Imperial Reserva · 2019</p>
          <p className="mt-0.5 text-sm text-muted-foreground">CVNE</p>
          <p className="mt-3 border-l-2 border-primary pl-3 text-sm leading-relaxed text-foreground">
            {t("landing.list.reason")}
          </p>
        </div>
        <div aria-hidden>
          <DimRow width="w-2/3" />
          <DimRow width="w-1/3" />
          <DimRow width="w-3/5" />
        </div>
      </div>
    </div>
  );
}

function LandingPage() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const steps = [
    { icon: Camera, text: t("landing.steps.one") },
    { icon: Star, text: t("landing.steps.two") },
    { icon: UtensilsCrossed, text: t("landing.steps.three") },
  ];

  return (
    <div className="paper-grain min-h-screen overflow-x-clip bg-background text-foreground">
      <header className={`${SHELL} flex items-center justify-between gap-3 py-5`}>
        <span className="font-serif text-2xl text-primary">Wine Diary</span>
        <nav className="flex items-center gap-4 text-sm sm:gap-6">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            {(["en", "es"] as const).map((code, i) => (
              <span key={code} className="flex items-center gap-1.5">
                {i > 0 && <span aria-hidden>/</span>}
                <button
                  type="button"
                  onClick={() => setLanguage(code)}
                  aria-pressed={language === code}
                  className={language === code ? "text-foreground" : "hover:text-foreground"}
                >
                  {code === "en" ? "English" : "Español"}
                </button>
              </span>
            ))}
          </div>
          <Link to="/auth" className="text-foreground underline-offset-4 hover:underline">
            {t("landing.signIn")}
          </Link>
        </nav>
      </header>

      <main>
        <section
          className={`${SHELL} grid gap-10 pb-16 pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-14 lg:pb-24 lg:pt-12`}
        >
          <div className="min-w-0">
            <h1 className="text-[2.75rem] font-medium leading-[1.02] text-foreground sm:text-6xl">
              {t("landing.hero.title")}
            </h1>
            <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground sm:text-lg">
              {t("landing.hero.text")}
            </p>
            <Cta className="mt-7" />
          </div>
          <LabelExample />
        </section>

        <section className="bg-wine-night text-wine-night-foreground">
          <div className={`${SHELL} grid gap-10 py-16 lg:grid-cols-2 lg:items-center lg:gap-14 lg:py-24`}>
            <div className="min-w-0">
              <h2 className="text-4xl font-medium leading-[1.08] sm:text-5xl">{t("landing.list.title")}</h2>
              <p className="mt-5 max-w-md text-base leading-relaxed text-wine-night-foreground/85 sm:text-lg">
                {t("landing.list.text")}
              </p>
            </div>
            <WineListExample />
          </div>
        </section>

        <section className={`${SHELL} py-14 lg:py-20`}>
          <ol className="grid gap-6 sm:grid-cols-3 sm:gap-8">
            {steps.map(({ icon: Icon, text }, i) => (
              <li key={text} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Icon size={20} aria-hidden />
                </span>
                <span className="min-w-0 font-serif text-2xl leading-tight text-foreground">
                  <span className="mr-2 text-primary">{i + 1}.</span>
                  {text}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className="paper-grain border-t border-border bg-parchment">
          <div className={`${SHELL} flex flex-col items-center py-16 text-center lg:py-20`}>
            <p className="max-w-2xl font-serif text-3xl leading-snug text-foreground sm:text-4xl">
              {t("landing.close.text")}
            </p>
            <Cta className="mt-8 justify-center" />
          </div>
        </section>
      </main>

      <footer className={`${SHELL} py-8 text-center text-sm text-muted-foreground`}>
        <Link to="/privacy" className="underline underline-offset-4 hover:text-foreground">
          {t("auth.privacyLink")}
        </Link>
      </footer>
    </div>
  );
}
