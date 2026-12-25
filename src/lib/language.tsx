import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";

import { i18next, detectBrowserLanguage, LANGUAGE_STORAGE_KEY, type LanguageCode } from "@/i18n";
import { FALLBACK_LANGUAGE, resolveLanguage } from "@/i18n/locales";
import { supabase } from "@/integrations/supabase/client";
import { captureClientError } from "@/lib/sentry-browser";

type LanguageCtx = {
  language: LanguageCode;
  setLanguage: (code: LanguageCode) => void;
};

const Ctx = createContext<LanguageCtx>({ language: FALLBACK_LANGUAGE, setLanguage: () => {} });

function readStored(): LanguageCode | null {
  try {
    const v = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return v ? resolveLanguage(v) : null;
  } catch {
    return null;
  }
}

async function readProfileLanguage(): Promise<LanguageCode | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("language")
    .eq("id", data.user.id)
    .maybeSingle();
  const value = (profile as { language?: string | null } | null)?.language;
  return value ? resolveLanguage(value) : null;
}

/** Pages a visitor can reach from the landing without signing in. */
const PUBLIC_PATHS = new Set(["/", "/auth", "/privacy"]);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>(FALLBACK_LANGUAGE);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const heldEnglish = useRef(false);

  const apply = useCallback((code: LanguageCode) => {
    setLanguageState(code);
    if (i18next.language !== code) void i18next.changeLanguage(code);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // After hydration: saved choice wins, then the browser's language. Exception:
  // a visit that starts on the landing page ("/") with no saved choice stays in
  // English, the main language, for as long as the visitor is on the public
  // pages. The browser's language applies again once they enter the app.
  useEffect(() => {
    const stored = readStored();
    if (stored) apply(stored);
    else if (window.location.pathname === "/") heldEnglish.current = true;
    else apply(detectBrowserLanguage());
    readProfileLanguage()
      .then((fromProfile) => {
        if (fromProfile) {
          apply(fromProfile);
          try {
            localStorage.setItem(LANGUAGE_STORAGE_KEY, fromProfile);
          } catch {
            /* storage unavailable */
          }
        }
      })
      .catch(() => {
        /* not signed in yet */
      });
  }, [apply]);

  useEffect(() => {
    if (!heldEnglish.current || PUBLIC_PATHS.has(pathname)) return;
    heldEnglish.current = false;
    if (!readStored()) apply(detectBrowserLanguage());
  }, [pathname, apply]);

  const setLanguage = useCallback(
    (code: LanguageCode) => {
      heldEnglish.current = false;
      apply(code);
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
      } catch {
        /* storage unavailable */
      }
      // The language already applied locally, so a failed save is not worth an
      // alert — but it must reach Sentry, or the choice silently won't stick.
      void supabase.auth.getUser().then(({ data }) => {
        if (!data.user) return;
        void supabase
          .from("profiles")
          .upsert({ id: data.user.id, language: code })
          .then(({ error }) => {
            if (error) {
              captureClientError(new Error(`profile language save failed: ${error.message}`), {
                area: "language",
              });
            }
          });
      });
    },
    [apply],
  );

  return <Ctx.Provider value={{ language, setLanguage }}>{children}</Ctx.Provider>;
}

export const useLanguage = () => useContext(Ctx);
