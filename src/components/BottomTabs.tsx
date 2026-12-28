import { Link, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const tabs = [
  { to: "/diary", labelKey: "nav.diary", within: ["/diary", "/search", "/entry", "/settings"] },
  { to: "/add", labelKey: "nav.add", within: ["/add"] },
  { to: "/menu", labelKey: "nav.lists", within: ["/menu", "/menus", "/wishlist"] },
  { to: "/taste", labelKey: "nav.taste", within: ["/taste"] },
] as const;

const isWithin = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

export function BottomTabs() {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fromTry = useRouterState({ select: (s) => !!(s.location.state as { fromTry?: boolean }).fromTry });
  // Focused, single-task flows own the bottom of the screen.
  if (pathname.startsWith("/bulk")) return null;
  return (
    <nav
      aria-label={t("nav.main")}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid h-16 max-w-md grid-cols-4 items-center px-3.5">
        {tabs.map((tab) => {
          const active =
            fromTry && isWithin(pathname, "/entry")
              ? tab.to === "/menu"
              : tab.within.some((base) => isWithin(pathname, base));
          return (
            <li key={tab.to}>
              <Link
                to={tab.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative grid h-12 place-items-center text-[15px]",
                  active ? "font-semibold text-primary" : "text-foreground",
                )}
              >
                {t(tab.labelKey)}
                {active && (
                  <img
                    src="/ink/under.svg"
                    alt=""
                    className="absolute bottom-1 left-1/2 h-[7px] w-[54px] -translate-x-1/2"
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
