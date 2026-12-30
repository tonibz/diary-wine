import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { i18next } from "@/i18n";
import { useLanguage } from "@/lib/language";
import { validateAuthSearch } from "@/lib/auth-search";
import { inAppBrowser } from "@/lib/in-app-browser";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/auth")({
  // Preserve where the user was heading (e.g. an OAuth consent screen) so they
  // land back there after signing in.
  // `mode` picks the form shown first (the landing's CTA opens sign-up).
  validateSearch: validateAuthSearch,

  head: () => ({
    meta: [
      { title: i18next.t("auth.metaTitle") },
      { name: "description", content: i18next.t("auth.metaDescription") },
      { property: "og:title", content: i18next.t("auth.metaTitle") },
      { property: "og:description", content: i18next.t("auth.tagline") },
    ],
  }),
  component: AuthPage,
});

// Supabase returns auth errors in English no matter which language the app runs
// in, so every message a user can actually trigger has to be mapped to a
// translation key here; anything unmapped falls back to the raw message.
function humanizeAuthError(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = message.toLowerCase();

  // Supabase's JS client throws AuthWeakPasswordError carrying
  // code: "weak_password" and a reasons array such as ["pwned"], ["length"] or
  // ["characters"]. Read those defensively — if the fields are absent, fall
  // through to the message checks.
  let code: string | undefined;
  let reasons: string[] | undefined;
  if (typeof err === "object" && err !== null) {
    const fields = err as Record<string, unknown>;
    if (typeof fields.code === "string") code = fields.code;
    if (Array.isArray(fields.reasons)) {
      reasons = fields.reasons.filter((r): r is string => typeof r === "string");
    }
  }

  if (
    code === "weak_password" ||
    lower.includes("weak and easy to guess") ||
    lower.includes("password is known to be weak")
  ) {
    if (reasons?.includes("pwned")) return i18next.t("auth.toast.leakedPassword");
    if (reasons?.includes("length") || lower.includes("should be at least")) {
      return i18next.t("auth.toast.passwordTooShort");
    }
    return i18next.t("auth.toast.weakPassword");
  }
  if (lower.includes("password should be at least")) {
    return i18next.t("auth.toast.passwordTooShort");
  }
  if (lower.includes("email not confirmed")) {
    return i18next.t("auth.toast.emailNotConfirmed");
  }
  if (lower.includes("invalid login credentials")) {
    return i18next.t("auth.toast.invalidCredentials");
  }
  if (lower.includes("user already registered")) {
    return i18next.t("auth.toast.userAlreadyRegistered");
  }
  return message || fallback;
}

function AuthPage() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const { next, mode: initialMode } = Route.useSearch();
  const [mode, setMode] = useState<"signin" | "signup">(initialMode ?? "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState<null | "google" | "apple" | "password" | "magic">(null);
  // Known only on the device: the server doesn't draw it.
  const [insideApp, setInsideApp] = useState<string | null>(null);
  useEffect(() => setInsideApp(inAppBrowser(navigator.userAgent)), []);
  const navigate = useNavigate();
  // Computed lazily: this route is server-rendered, so `window` is absent at render.
  const returnTo = () => (next ? `${window.location.origin}${next}` : window.location.origin);

  function goAfterAuth() {
    if (next) {
      window.location.href = returnTo();
      return;
    }
    navigate({ to: "/diary" });
  }

  async function withProvider(provider: "google" | "apple") {
    setBusy(provider);
    try {
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: returnTo(),
      });
      if (result.error) throw result.error instanceof Error ? result.error : new Error(String(result.error));
      if (result.redirected) return;
      goAfterAuth();
    } catch (err) {
      toast.error(humanizeAuthError(err, t("auth.toast.signInFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("password");
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: returnTo(),
            data: { display_name: displayName || email.split("@")[0] },
          },
        });
        if (error) throw error;
        toast.success(t("auth.toast.welcome"));
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      goAfterAuth();
    } catch (err) {
      toast.error(humanizeAuthError(err, t("auth.toast.somethingWrong")));
    } finally {
      setBusy(null);
    }
  }

  async function sendMagicLink() {
    if (!email) {
      toast.error(t("auth.toast.enterEmailFirst"));
      return;
    }
    setBusy("magic");
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: returnTo() },
      });
      if (error) throw error;
      toast.success(t("auth.toast.checkInbox"));
    } catch (err) {
      toast.error(humanizeAuthError(err, t("auth.toast.couldNotSendLink")));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="paper flex min-h-screen flex-col items-center bg-background px-6 pb-8 pt-10">
      <div className="w-full max-w-sm">
        <Link to="/" className="hand hand-xs inline-grid h-11 place-items-center text-primary">
          {t("auth.appName")}
        </Link>
        <div className="mb-9 mt-5 flex items-end justify-between gap-5">
          <h1 className="hand hand-lg text-balance text-primary">{mode === "signup" ? t("auth.startTitle") : t("auth.backTitle")}</h1>
          <img src="/ink/candle.svg" alt="" className="h-[104px] flex-none" />
        </div>

        <div className="space-y-3">
          {insideApp ? (
            <p>{t("auth.insideApp", { app: insideApp })}</p>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="h-[3.25rem] w-full border-foreground text-base font-semibold"
              disabled={busy !== null}
              onClick={() => withProvider("google")}
            >
              {busy === "google" ? "…" : t("auth.continueWithGoogle")}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="h-[3.25rem] w-full border-foreground text-base font-semibold"
            disabled={busy !== null}
            onClick={() => withProvider("apple")}
          >
            {busy === "apple" ? "…" : t("auth.continueWithApple")}
          </Button>

          <div className="flex items-center gap-3 py-2">
            <div className="h-px flex-1 bg-border" />
            <span className="text-sm text-muted-foreground">{t("auth.or")}</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="dn">{t("auth.yourName")}</Label>
                <Input
                  id="dn"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t("auth.namePlaceholder")}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("auth.email")}</Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw">{t("auth.password")}</Label>
              <Input
                id="pw"
                type="password"
                required
                minLength={6}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button type="submit" disabled={busy !== null} className="btn-ink w-full disabled:opacity-50">
              {busy === "password" ? t("common.oneMoment") : mode === "signin" ? t("auth.signIn") : t("auth.createAccount")}
            </button>
            <button
              type="button"
              onClick={sendMagicLink}
              disabled={busy !== null}
              className="h-11 w-full font-medium underline underline-offset-4"
            >
              {busy === "magic" ? t("auth.sendingLink") : t("auth.magicLink")}
            </button>
            <button
              type="button"
              className="!mt-0 h-11 w-full text-muted-foreground"
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
            >
              {mode === "signin" ? t("auth.newHere") : t("auth.alreadyHaveOne")}
            </button>
          </form>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 border-t border-border pt-3 text-sm">
          {(["en", "es"] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLanguage(code)}
              aria-pressed={language === code}
              className={cn("h-11 px-2", language === code ? "font-semibold" : "text-muted-foreground")}
            >
              {code === "en" ? "English" : "Español"}
            </button>
          ))}
        </div>

        <p className="text-center text-sm text-muted-foreground">
          <Link to="/privacy" className="inline-grid h-11 place-items-center underline underline-offset-4">
            {t("auth.privacyLink")}
          </Link>
        </p>
      </div>
    </div>
  );
}
