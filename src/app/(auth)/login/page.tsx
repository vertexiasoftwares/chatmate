"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  AuthInputShell,
  AuthPasswordField,
  AuthSplitLayout,
} from "@/components/auth/auth-split-layout";
import { Loader2, Lock, Mail } from "lucide-react";

// `useSearchParams` opts the component out of static prerendering
// unless it sits under a Suspense boundary. We split the form into
// a child component so the outer page can prerender the chrome
// (background, card frame) while the form hydrates with the query
// string on the client.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const searchParams = useSearchParams();
  // Forwarded from `/join/<token>` when the visitor already has an
  // account. After a successful sign-in we send them to the join
  // page to accept rather than to /dashboard.
  const inviteToken = searchParams.get("invite");
  const t = useTranslations("LoginPage");
  // Set by /auth/callback when an emailed link (confirmation, password
  // reset) could not be turned into a session — see src/lib/auth/callback.ts.
  const linkError = searchParams.get("error");
  const linkErrorMessage =
    linkError === "link_expired"
      ? t("linkExpired")
      : linkError === "link_invalid"
        ? t("linkInvalid")
        : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    // Full-page navigation (not router.push) so the browser issues a
    // fresh top-level request that carries the just-written Supabase
    // auth cookies to the middleware gating /dashboard. A soft
    // client-side navigation can reach the protected route before the
    // server observes the new session, so the middleware bounces it
    // back to /login — which looks like the page "just refreshing"
    // instead of signing in (issue #365). Mirrors the deliberate full
    // reload the invite-accept flow already uses in join/[token].
    const nextParam = searchParams.get("next");
    const safeNext =
      nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
        ? nextParam
        : "/dashboard";
    const destination = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : safeNext;
    window.location.href = destination;
  };

  return (
    <AuthSplitLayout
      title={inviteToken ? t("titleAccept") : t("signIn")}
      subtitle={inviteToken ? t("descAccept") : t("descWelcome")}
      badge={inviteToken ? "Team Invitation" : undefined}
    >
      <form onSubmit={handleLogin} className="flex flex-col gap-4">
        {linkErrorMessage && !error && (
          <div className="auth-stagger-1 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {linkErrorMessage}
          </div>
        )}
        {error && (
          <div className="auth-stagger-1 rounded-xl border border-red-500/25 bg-red-50 px-4 py-3 text-sm text-red-600">
            {error}
          </div>
        )}

        <div className="auth-stagger-2 flex flex-col gap-1.5">
          <Label htmlFor="email" className="text-xs font-medium text-zinc-600">
            {t("emailLabel")}
          </Label>
          <AuthInputShell icon={<Mail className="h-4 w-4" />}>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder={t("emailPlaceholder")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full bg-transparent text-sm text-[#18181B] placeholder:text-zinc-400 focus:outline-none"
            />
          </AuthInputShell>
        </div>

        <div className="auth-stagger-3 flex flex-col gap-1.5">
          <Label htmlFor="password" className="text-xs font-medium text-zinc-600">
            {t("passwordLabel")}
          </Label>
          <AuthPasswordField
            id="password"
            autoComplete="current-password"
            placeholder={t("passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            icon={<Lock className="h-4 w-4" />}
          />
          <Link
            href="/forgot-password"
            className="mt-1 self-end text-xs font-medium text-[#7C3AED] hover:text-[#4C1D95] transition-colors"
          >
            {t("forgotPassword")}
          </Link>
        </div>

        <div className="auth-stagger-4 pt-1">
          <Button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985] disabled:opacity-60"
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("signingIn")}
              </span>
            ) : (
              t("signIn")
            )}
          </Button>
        </div>
      </form>

      <p className="auth-stagger-5 mt-6 text-center text-sm text-zinc-500">
        {t("noAccount")}{" "}
        <Link
          href={
            inviteToken
              ? `/signup?invite=${encodeURIComponent(inviteToken)}`
              : "/signup"
          }
          className="font-semibold text-[#7C3AED] hover:text-[#4C1D95] transition-colors"
        >
          {t("createAccount")}
        </Link>
      </p>
    </AuthSplitLayout>
  );
}
