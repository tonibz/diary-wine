import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { BottomTabs } from "@/components/BottomTabs";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { AuthLoading } from "@/components/AuthLoading";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated")({
  // SSR renders only the loading shell (the gate is "checking" on the server),
  // so a direct hit on a protected URL paints a spinner, never a blank page.
  component: Layout,
});

/**
 * Three explicit states. The old guard resolved the session in `beforeLoad`,
 * so an OAuth return rendered nothing while the check was in flight (and
 * bounced to /auth when the tokens in the URL had not been read yet).
 */
function Gate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  if (loading) return <AuthLoading label={t("common.oneMoment")} />;
  if (!user) return <AuthLoading label={t("common.takingYouToSignIn")} />;
  return <>{children}</>;
}

function Layout() {
  const night = useRouterState({ select: (s) => /^\/menus?(\/|$)/.test(s.location.pathname) });
  return (
    <AuthProvider>
      <Gate>
        <div className={cn("paper min-h-screen bg-background pb-24", night && "night")}>
          <div className="mx-auto max-w-md">
            <Outlet />
          </div>
          <BottomTabs />
        </div>
      </Gate>
    </AuthProvider>
  );
}
