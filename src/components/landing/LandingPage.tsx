import { Link } from "@tanstack/react-router";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BigGlass, Loop } from "@/components/Ink";
import { LandingBottlePhoto } from "@/components/landing/LandingBottlePhoto";
import { StarRating } from "@/components/StarRating";
import { formatNumber } from "@/lib/format";
import { useLanguage } from "@/lib/language";
import { cn } from "@/lib/utils";

const SHELL = "mx-auto w-full max-w-[1080px] px-6 sm:px-8";
const TITLE = "hand text-balance text-[2.5rem] leading-[1.12] sm:text-[3.375rem]";
const LEAD = "mt-5 max-w-[27rem] text-[17px] leading-relaxed text-muted-foreground";

/** The public page: three pages of someone's diary, each showing one thing the app does. */
export function LandingPage() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();

  return (
    <div className="paper min-h-screen overflow-x-clip bg-background text-foreground">
      <header className={cn(SHELL, "flex items-center justify-between gap-3 py-4")}>
        <span className="hand hand-xs whitespace-nowrap text-primary sm:text-2xl">Wine Diary</span>
        <nav className="flex items-center gap-1 text-sm">
          {(["en", "es"] as const).map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              onClick={() => setLanguage(code)}
              aria-pressed={language === code}
              className={cn("h-11 px-2", language === code ? "font-semibold" : "text-muted-foreground")}
            >
              {code === "en" ? "English" : "Español"}
            </button>
          ))}
          <Link to="/auth" className="grid h-11 place-items-center whitespace-nowrap pl-2.5 font-medium underline underline-offset-4">
            {t("landing.signIn")}
          </Link>
        </nav>
      </header>

      <main>
        <section className={cn(SHELL, "grid gap-14 pb-20 pt-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:items-center lg:gap-16 lg:pb-28 lg:pt-10")}>
          <div className="min-w-0">
            <h1 className="hand -ml-1 origin-left -rotate-2 text-balance text-[3.125rem] leading-[1.08] text-primary [-webkit-text-stroke-width:1px] sm:text-[4.75rem]">
              {t("landing.hero.title")}
            </h1>
            <p className={LEAD}>{t("landing.hero.text")}</p>
            <Cta className="mt-8" />
          </div>
          <LabelPage />
        </section>

        <section className="night bg-background">
          <div className={cn(SHELL, "grid gap-12 py-20 lg:grid-cols-2 lg:items-center lg:gap-20 lg:py-28")}>
            <div className="min-w-0">
              <h2 className={TITLE}>{t("landing.list.title")}</h2>
              <p className={LEAD}>{t("landing.list.text")}</p>
              <img src="/ink/table.svg" alt="" className="mt-12 hidden w-[210px] lg:block" />
            </div>
            <ListPage />
          </div>
        </section>

        <section className={cn(SHELL, "grid gap-12 py-20 lg:grid-cols-2 lg:items-center lg:gap-20 lg:py-28")}>
          <div className="min-w-0">
            <h2 className={cn(TITLE, "text-primary")}>{t("landing.taste.title")}</h2>
            <p className={LEAD}>{t("landing.taste.text")}</p>
          </div>
          <TastePage />
        </section>

        <section className={cn(SHELL, "flex flex-col items-center pb-20 text-center")}>
          <img src="/ink/candle.svg" alt="" className="h-[190px]" />
          <p className="hand mt-9 max-w-[34rem] text-balance text-[1.625rem] leading-snug sm:text-[2rem]">{t("landing.close.text")}</p>
          <Cta className="mt-8 flex-col" />
        </section>
      </main>

      <footer className={cn(SHELL, "border-t border-border py-4 text-center text-sm text-muted-foreground")}>
        <Link to="/privacy" className="inline-grid h-11 place-items-center underline underline-offset-4">
          {t("auth.privacyLink")}
        </Link>
      </footer>
    </div>
  );
}

function Cta({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2.5", className)}>
      <Link to="/auth" search={{ mode: "signup" }} className="btn-ink px-9">
        {t("landing.cta")}
      </Link>
      <span className="text-sm text-muted-foreground">{t("landing.freeToStart")}</span>
    </div>
  );
}

function Example({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useTranslation();
  return (
    <figure className={cn("mx-auto w-full min-w-0 max-w-[430px]", className)}>
      {children}
      <figcaption className="mt-5 text-[13px] text-muted-foreground">{t("landing.example.label")}</figcaption>
    </figure>
  );
}

/** Producer, appellation, grape and wine names are never translated. */
function LabelPage() {
  const { t } = useTranslation();
  const facts = [
    { label: t("landing.example.producer"), text: "R. López de Heredia" },
    { label: t("landing.example.appellation"), text: "Rioja" },
    { label: t("landing.example.vintage"), text: "2004" },
    { label: t("landing.example.type"), text: t("landing.example.typeValue"), guess: true },
    { label: t("landing.example.grape"), text: "Tempranillo", guess: true },
  ];
  return (
    <Example>
      <div className="flex items-end gap-5">
        <LandingBottlePhoto alt={t("landing.example.photoAlt")} className="w-[54%] flex-none -rotate-2" />
        <img src="/ink/corkscrew.svg" alt="" className="mx-auto h-[104px] rotate-6 sm:h-[128px]" />
      </div>
      <p className="hand mt-8 text-[2rem] leading-none text-primary">Viña Bosconia</p>
      <div className="mt-4">
        <StarRating value={5} size={20} />
      </div>
      <dl className="mt-5">
        {facts.map((f, i) => (
          <div
            key={f.label}
            className="write-in flex min-h-[38px] items-baseline gap-3 border-b border-border pb-1.5 pt-2"
            style={{ "--write-delay": `${300 + i * 260}ms` } as CSSProperties}
          >
            <dt className="w-[104px] flex-none text-[13px] text-muted-foreground">{f.label}</dt>
            <dd className="min-w-0 flex-1 font-medium">{f.text}</dd>
            {f.guess && <span className="hand hand-xs flex-none text-primary">{t("entry.book.guess")}</span>}
          </div>
        ))}
      </dl>
      <p className="mt-3.5 text-[13px] leading-snug text-muted-foreground">{t("landing.example.caption")}</p>
    </Example>
  );
}

const LINES = [
  { name: "Morgon", producer: "Marcel Lapierre", year: "2023", price: 71 },
  { name: "Imperial Reserva", producer: "CVNE", year: "2019", price: 68 },
  { name: "Camins del Priorat", producer: "Álvaro Palacios", year: "2022", price: 66 },
  { name: "Tres Picos", producer: "Borsao", year: "2022", price: 44 },
  { name: "Rosso di Montalcino", producer: "Ciacci Piccolomini", year: "2022", price: 62 },
];

function ListPage() {
  const { t } = useTranslation();
  return (
    <Example>
      <h3 className="text-sm font-semibold">{t("wineType.red")}</h3>
      <ul className="mt-1.5">
        {LINES.map((l, i) => {
          const first = i === 1;
          const second = i === 3;
          return (
            <li key={l.name} className={cn("flex items-baseline gap-3.5", first ? "py-4" : "py-2", (first || second) && "font-semibold")}>
              <span className="min-w-0 flex-1">
                <span className="relative inline-block">
                  {l.name} <span className="font-normal text-muted-foreground">{l.year}</span>
                  {first && <Loop className="-left-3.5 -top-2 h-[calc(100%+18px)] w-[calc(100%+30px)]" />}
                  {second && <img src="/ink/under.svg" alt="" className="absolute -bottom-1.5 -left-1 h-2 w-[calc(100%+8px)] max-w-none" />}
                </span>
                <span className={cn("block text-[13px] font-normal text-muted-foreground", (first || second) && "mt-2.5")}>{l.producer}</span>
              </span>
              <span>{l.price}</span>
            </li>
          );
        })}
      </ul>
      <p className="hand mt-7 text-[1.375rem] leading-snug">{t("landing.list.reason")}</p>
    </Example>
  );
}

const GLASSES = [
  { grape: "Tempranillo", average: 4.3 },
  { grape: "Nebbiolo", average: 3.6 },
  { grape: "Chardonnay", average: 1.9 },
];

function TastePage() {
  return (
    <Example>
      <ul className="grid grid-cols-3 gap-4">
        {GLASSES.map((g) => (
          <li key={g.grape} className="text-center">
            <span className="flex justify-center">
              <BigGlass level={g.average / 5} width={96} />
            </span>
            <span className="hand mt-3 block text-[1.75rem] leading-none text-primary">
              {formatNumber(g.average, { minimumFractionDigits: 1 })}
            </span>
            <span className="mt-2 block text-sm font-medium">{g.grape}</span>
          </li>
        ))}
      </ul>
    </Example>
  );
}
