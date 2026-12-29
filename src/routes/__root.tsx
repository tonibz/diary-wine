import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { LanguageProvider } from "../lib/language";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  const { t } = useTranslation();

  return (
    <div className="paper flex min-h-screen items-center justify-center bg-background px-6">
      <div className="max-w-md text-center">
        <img src="/ink/corkscrew.svg" alt="" className="mx-auto h-[150px]" />
        <h1 className="hand hand-md mt-6 text-balance text-primary">{t("notFound.title")}</h1>
        <p className="mt-3 text-muted-foreground">
          {t("notFound.message")}
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="btn-ink px-8"
          >
            {t("notFound.home")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="paper flex min-h-screen items-center justify-center bg-background px-6">
      <div className="max-w-md text-center">
        <p className="text-muted-foreground">
          Algo ha fallado al cargar la página. Recárgala y, si sigue igual, vuelve en un rato.
        </p>
        <p className="mt-3 text-muted-foreground">
          Something went wrong loading the page. Reload it, and if it keeps happening, come back in a little while.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="btn-ink px-8"
          >
            Probar otra vez / Try again
          </button>
          <a
            href="/"
            className="grid min-h-11 place-items-center px-5 font-medium underline underline-offset-4"
          >
            Inicio / Home
          </a>
        </div>
      </div>
    </div>
  );
}

/** What a link to the app shows in a chat. Full address: chat apps don't resolve relative ones. */
const SHARE_IMAGE = "https://diary.wine/og-wine-diary.jpg";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Wine Diary" },
      { name: "description", content: "Keep a personal log of the wines you try, learn what you like, and decide what to order next." },
      { property: "og:title", content: "Wine Diary" },
      { property: "og:description", content: "A warm, personal notebook for the wines you taste." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:image", content: SHARE_IMAGE },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "Remember every wine you loved. A bottle of Viña Bosconia pasted on a diary page." },
      { name: "twitter:image", content: SHARE_IMAGE },
      { name: "apple-mobile-web-app-title", content: "Wine Diary" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico?v=2", type: "image/x-icon" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Familjen+Grotesk:wght@400;500;600&family=Nothing+You+Could+Do&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: lang and the landing gate attribute are set on
    // this element outside React (LanguageProvider, the "/" inline script).
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        {/* Without this every toast.error() in the app is silent. */}
        <Toaster position="bottom-center" offset={{ bottom: "5.5rem" }} mobileOffset={{ bottom: "5.5rem" }} closeButton />
      </LanguageProvider>
    </QueryClientProvider>
  );
}
