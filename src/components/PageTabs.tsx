import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const under = (
  <img src="/ink/under.svg" alt="" className="absolute -inset-x-1 bottom-[5px] h-[7px] w-[calc(100%+8px)] max-w-none" />
);
const look = (on: boolean) =>
  cn("relative flex h-11 items-center whitespace-nowrap", on ? "font-semibold text-primary" : "text-muted-foreground");

/** The two lists: the restaurant's, and the wines still to try. */
export function ListTabs({ on, children }: { on: "restaurant" | "try"; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-[22px]">
      <Link to="/menu" className={look(on === "restaurant")} aria-current={on === "restaurant" ? "page" : undefined}>
        {t("lists.restaurant")}
        {on === "restaurant" && under}
      </Link>
      <Link to="/wishlist" className={look(on === "try")} aria-current={on === "try" ? "page" : undefined}>
        {t("lists.toTry")}
        {on === "try" && under}
      </Link>
      {children && <span className="ml-auto">{children}</span>}
    </div>
  );
}

/** A choice between a few words, the chosen one underlined. */
export function InkChoice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-[22px]">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={look(o.value === value)}>
          {o.label}
          {o.value === value && under}
        </button>
      ))}
    </div>
  );
}
