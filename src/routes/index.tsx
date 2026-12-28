import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";

import { AuthProvider, useAuth } from "@/lib/auth-context";
import { AuthLoading } from "@/components/AuthLoading";
import { LandingPage } from "@/components/landing/LandingPage";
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
