"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  AuthInputShell,
  AuthPasswordField,
  AuthSplitLayout,
} from "@/components/auth/auth-split-layout";
import {
  Building2,
  CheckCircle,
  Loader2,
  Lock,
  Mail,
  Phone,
  User,
} from "lucide-react";

// `useSearchParams` opts the component out of static prerendering
// unless wrapped in Suspense — same pattern as /login.
export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupPageInner />
    </Suspense>
  );
}

function SignupPageInner() {
  const searchParams = useSearchParams();
  // When the user lands here from `/join/<token>` we carry the
  // invite token in the query so it survives the signup → email
  // verification → redirect round-trip. `emailRedirectTo` below
  // sends the verified user to /join/<token> so they land on the
  // redeem step instead of being dropped on /dashboard.
  const inviteToken = searchParams.get("invite");
  const t = useTranslations("SignupPage");

  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const supabase = createClient();

  const handleSignup = async (e: React.FormEvent) => {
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

    setLoading(true);

    // Always name our own origin as the place the confirmation link
    // returns to. /auth/callback exchanges the link for a session and
    // forwards to `next`.
    const next = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : "/dashboard";
    const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          ...(inviteToken
            ? {}
            : {
                business_name: businessName.trim(),
                business_phone: businessPhone.trim(),
              }),
        },
        emailRedirectTo,
      },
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
        subtitle={
          inviteToken
            ? "Check your inbox to verify your email and join your team."
            : "Verify your email address to activate your ChatMate CRM workspace."
        }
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
          <Link
            href={
              inviteToken
                ? `/login?invite=${encodeURIComponent(inviteToken)}`
                : "/login"
            }
          >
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

  if (process.env.NEXT_PUBLIC_INTERNAL_SIGNUP_ONLY === "true" && !inviteToken) {
    return (
      <AuthSplitLayout
        title="Internal Testing Only"
        subtitle="Public self-registration is disabled on this ChatMate CRM internal test environment."
        badge="Controlled Access"
      >
        <div className="auth-stagger-2 rounded-2xl border border-[#7C3AED]/20 bg-[#F6F5F9] p-5 text-sm text-zinc-600 leading-relaxed">
          Use a provisioned test account or an authorized workspace invitation link to access ChatMate CRM.
        </div>

        <div className="auth-stagger-3 mt-6">
          <Link href="/login">
            <Button className="h-12 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985]">
              {t("signIn")}
            </Button>
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      title={inviteToken ? t("titleJoin") : "Create your account"}
      subtitle={
        inviteToken
          ? t("descJoin")
          : "Start your ChatMate CRM by Vertexia workspace"
      }
      badge={inviteToken ? "Team Invitation" : undefined}
    >
      <form onSubmit={handleSignup} className="flex flex-col gap-3">
        {error && (
          <div className="auth-stagger-1 rounded-xl border border-red-500/25 bg-red-50 px-4 py-3 text-sm text-red-600">
            {error}
          </div>
        )}

        <div className="auth-stagger-2 flex flex-col gap-1.5">
          <Label htmlFor="fullName" className="text-xs font-medium text-zinc-600">
            {t("fullNameLabel")}
          </Label>
          <AuthInputShell icon={<User className="h-4 w-4" />}>
            <input
              id="fullName"
              type="text"
              placeholder={t("fullNamePlaceholder")}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              className="w-full bg-transparent text-sm text-[#18181B] placeholder:text-zinc-400 focus:outline-none"
            />
          </AuthInputShell>
        </div>

        {!inviteToken && (
          <div className="auth-stagger-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="businessName"
                className="text-xs font-medium text-zinc-600"
              >
                Business name
              </Label>
              <AuthInputShell icon={<Building2 className="h-4 w-4" />}>
                <input
                  id="businessName"
                  type="text"
                  placeholder="Acme Retail Pvt Ltd"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  required
                  className="w-full bg-transparent text-sm text-[#18181B] placeholder:text-zinc-400 focus:outline-none"
                />
              </AuthInputShell>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="businessPhone"
                className="text-xs font-medium text-zinc-600"
              >
                Business phone
              </Label>
              <AuthInputShell icon={<Phone className="h-4 w-4" />}>
                <input
                  id="businessPhone"
                  type="tel"
                  placeholder="+92 300 1234567"
                  value={businessPhone}
                  onChange={(e) => setBusinessPhone(e.target.value)}
                  required
                  className="w-full bg-transparent text-sm text-[#18181B] placeholder:text-zinc-400 focus:outline-none"
                />
              </AuthInputShell>
            </div>
          </div>
        )}

        <div className="auth-stagger-3 flex flex-col gap-1.5">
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
            autoComplete="new-password"
            placeholder={t("passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            icon={<Lock className="h-4 w-4" />}
          />
        </div>

        <div className="auth-stagger-4 flex flex-col gap-1.5">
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
            disabled={loading}
            className="h-11 w-full rounded-xl bg-[#7C3AED] text-sm font-semibold text-white shadow-md shadow-[#7C3AED]/20 transition-all duration-150 hover:bg-[#6D28D9] active:scale-[0.985] disabled:opacity-60"
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("creating")}
              </span>
            ) : (
              t("submit")
            )}
          </Button>
        </div>
      </form>

      <p className="auth-stagger-5 mt-4 text-center text-sm text-zinc-500">
        {t("haveAccount")}{" "}
        <Link
          href={
            inviteToken
              ? `/login?invite=${encodeURIComponent(inviteToken)}`
              : "/login"
          }
          className="font-semibold text-[#7C3AED] hover:text-[#4C1D95] transition-colors"
        >
          {t("signIn")}
        </Link>
      </p>
    </AuthSplitLayout>
  );
}
