"use client";

// ============================================================
// /reset-password — the form the password-reset email leads to.
//
// The emailed link lands on /auth/callback, which exchanges it for a
// session and 303s here. So on arrival the visitor either has a
// recovery session (show the form) or doesn't (the link was spent,
// expired, or opened in a browser without the PKCE verifier cookie —
// say so, with a way to request a new one).
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  AuthPasswordField,
  AuthSplitLayout,
} from "@/components/auth/auth-split-layout";
import { CheckCircle, Loader2, Lock, MailX } from "lucide-react";

type Status = "checking" | "ready" | "expired" | "done";

export default function ResetPasswordPage() {
  const t = useTranslations("ResetPasswordPage");
  const supabase = createClient();

  const [status, setStatus] = useState<Status>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!cancelled) setStatus(user ? "ready" : "expired");
    });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError(t("passwordsMismatch"));
      return;
    }
    if (password.length < 6) {
      setError(t("passwordTooShort"));
      return;
    }

    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);

    if (error) {
      setError(error.message);
      return;
    }
    setStatus("done");
  };

  if (status === "checking") {
    return (
      <AuthSplitLayout
        title={t("title")}
        subtitle="Verifying your password recovery session..."
      >
        <div className="auth-stagger-2 flex items-center gap-2.5 rounded-xl bg-[#F6F5F9] px-4 py-4 text-sm text-zinc-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#7C3AED]" />
          {t("checking")}
        </div>
      </AuthSplitLayout>
    );
  }

  if (status === "expired") {
    return (
      <AuthSplitLayout
        title={t("expiredTitle")}
        subtitle={t("expiredDesc")}
      >
        <div className="auth-stagger-2 mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <MailX className="h-6 w-6" />
        </div>
        <div className="auth-stagger-3 flex flex-col gap-3">
          <Link href="/forgot-password">
            <Button className="h-12 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985]">
              {t("requestNewLink")}
            </Button>
          </Link>
          <Link href="/login">
            <Button
              variant="outline"
              className="h-12 w-full rounded-xl border-zinc-200 bg-white text-sm font-semibold text-[#18181B] hover:bg-[#F6F5F9]"
            >
              {t("backToSignIn")}
            </Button>
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  if (status === "done") {
    return (
      <AuthSplitLayout
        title={t("successTitle")}
        subtitle={t("successDesc")}
      >
        <div className="auth-stagger-2 mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-[#7C3AED]/10 text-[#7C3AED]">
          <CheckCircle className="h-6 w-6" />
        </div>
        <div className="auth-stagger-3">
          <Button
            className="h-12 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985]"
            onClick={() => {
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full reload so the auth cookies reach the middleware
              window.location.href = "/dashboard";
            }}
          >
            {t("continueToDashboard")}
          </Button>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout title={t("title")} subtitle={t("desc")}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div className="auth-stagger-1 rounded-xl border border-red-500/25 bg-red-50 px-4 py-3 text-sm text-red-600">
            {error}
          </div>
        )}

        <div className="auth-stagger-2 flex flex-col gap-1.5">
          <Label htmlFor="password" className="text-xs font-medium text-zinc-600">
            {t("passwordLabel")}
          </Label>
          <AuthPasswordField
            id="password"
            autoComplete="new-password"
            placeholder={t("passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            icon={<Lock className="h-4 w-4" />}
          />
        </div>

        <div className="auth-stagger-3 flex flex-col gap-1.5">
          <Label
            htmlFor="confirmPassword"
            className="text-xs font-medium text-zinc-600"
          >
            {t("confirmPasswordLabel")}
          </Label>
          <AuthPasswordField
            id="confirmPassword"
            autoComplete="new-password"
            placeholder={t("confirmPasswordPlaceholder")}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            icon={<Lock className="h-4 w-4" />}
          />
        </div>

        <div className="auth-stagger-4 pt-1">
          <Button
            type="submit"
            disabled={saving}
            className="h-12 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985] disabled:opacity-60"
          >
            {saving ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("saving")}
              </span>
            ) : (
              t("submit")
            )}
          </Button>
        </div>
      </form>
    </AuthSplitLayout>
  );
}
