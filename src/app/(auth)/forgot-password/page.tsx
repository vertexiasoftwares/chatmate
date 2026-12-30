"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  AuthInputShell,
  AuthSplitLayout,
} from "@/components/auth/auth-split-layout";
import { ArrowLeft, CheckCircle, Loader2, Mail } from "lucide-react";

export default function ForgotPasswordPage() {
  const t = useTranslations("ForgotPasswordPage");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const supabase = createClient();

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    // The emailed link returns to /auth/callback, which exchanges it
    // for a recovery session and forwards to /reset-password (issue
    // #592). Supabase must allow this origin under Authentication →
    // URL Configuration → Redirect URLs; see docs/auth-emails.md.
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    setSuccess(true);
    setLoading(false);
  };

  if (success) {
    return (
      <AuthSplitLayout
        title={t("checkEmailTitle")}
        subtitle="Follow the secure link we sent to reset your password."
      >
        <div className="auth-stagger-2 rounded-2xl border border-[#7C3AED]/20 bg-[#F6F5F9] p-6">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#7C3AED]/10 text-[#7C3AED]">
            <CheckCircle className="h-6 w-6" />
          </div>
          <p className="text-sm text-zinc-600 leading-relaxed">
            {t.rich("checkEmailDesc", {
              email,
              strong: (chunks) => (
                <span className="font-semibold text-[#18181B]">{chunks}</span>
              ),
            })}
          </p>
        </div>

        <div className="auth-stagger-3 mt-6">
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

  return (
    <AuthSplitLayout title={t("title")} subtitle={t("desc")}>
      <form onSubmit={handleReset} className="flex flex-col gap-4">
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

        <div className="auth-stagger-3 pt-1">
          <Button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985] disabled:opacity-60"
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("sending")}
              </span>
            ) : (
              t("sendLink")
            )}
          </Button>
        </div>
      </form>

      <Link
        href="/login"
        className="auth-stagger-4 mt-6 flex items-center justify-center gap-2 text-sm font-medium text-zinc-500 hover:text-[#7C3AED] transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("backToSignIn")}
      </Link>
    </AuthSplitLayout>
  );
}
