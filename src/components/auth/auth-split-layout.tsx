"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { ChatMateLogo } from "@/components/brand/chatmate-logo";
import "./auth-split-layout.css";

interface AuthSplitLayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  badge?: string;
}

export function AuthSplitLayout({
  title,
  subtitle,
  children,
  badge,
}: AuthSplitLayoutProps) {
  return (
    <div className="relative flex min-h-dvh w-full bg-[#FFFFFF] text-[#18181B]">
      {/* Left Brand Panel (Desktop split-screen) */}
      <aside className="relative hidden lg:flex lg:w-[46%] xl:w-[48%] flex-col justify-between bg-[#FFFFFF] p-10 xl:p-12 select-none">
        {/* Decorative shapes clipped strictly inside their own container */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          {/* Large organic curved purple primary shape */}
          <div className="auth-bg-gradient absolute -top-16 -left-16 h-[96%] w-[104%] rounded-br-[360px] rounded-tr-[120px] shadow-2xl shadow-[#4C1D95]/20" />

          {/* Subtle inner light-purple glow */}
          <div className="auth-bg-gradient opacity-25 absolute top-10 left-10 h-64 w-64 rounded-full blur-3xl" />

          {/* Layered 3D-shaded circular orbs entering from side/bottom edges */}
          <div
            className="auth-orb-enter-left absolute -bottom-20 -left-14 h-56 w-56 rounded-full shadow-2xl shadow-[#4C1D95]/30"
            style={{
              background:
                "radial-gradient(circle at 32% 28%, #A78BFA 0%, #7C3AED 55%, #4C1D95 100%)",
            }}
          />
          <div
            className="auth-orb-enter-bottom absolute bottom-6 left-[42%] h-40 w-40 rounded-full shadow-2xl shadow-[#4C1D95]/25"
            style={{
              background:
                "radial-gradient(circle at 30% 25%, #A78BFA 0%, #7C3AED 58%, #4C1D95 100%)",
            }}
          />
        </div>

        {/* Brand Header */}
        <div className="auth-brand-enter relative z-10 flex items-center gap-3 pt-1 pl-1">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-md ring-2 ring-white/80">
            <ChatMateLogo
              variant="light"
              alt="ChatMate CRM"
              className="h-full w-full"
            />
          </div>
          <div className="flex flex-col text-white">
            <span className="text-base font-semibold tracking-tight leading-tight">
              ChatMate CRM
            </span>
            <span className="text-xs font-medium text-white/80">
              by Vertexia
            </span>
          </div>
        </div>

        {/* Left Panel Main Copy */}
        <div className="auth-brand-copy-enter relative z-10 my-auto max-w-md pl-1 pb-8">
          <h2 className="text-3xl xl:text-[40px] font-bold tracking-tight text-white leading-[1.15]">
            Welcome to ChatMate
          </h2>
          <p className="mt-3.5 text-base xl:text-lg text-white/85 leading-relaxed">
            Business conversations, built for better connections.
          </p>
        </div>

        <div className="auth-brand-copy-enter relative z-10 pl-1 text-xs font-medium text-white/75">
          Vertexia Commercial WhatsApp CRM
        </div>
      </aside>

      {/* Right Authentication Panel */}
      <main className="relative flex flex-1 flex-col justify-center px-5 py-6 sm:px-10 lg:px-12 xl:px-16 bg-[#FFFFFF]">
        {/* Subtle bottom-right decorative orb clipped in its own container */}
        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute inset-0 overflow-hidden"
        >
          <div
            className="auth-orb-enter-right absolute -bottom-24 -right-24 h-52 w-52 rounded-full shadow-xl shadow-[#7C3AED]/20"
            style={{
              background:
                "radial-gradient(circle at 30% 30%, #A78BFA 0%, #7C3AED 60%, #4C1D95 100%)",
            }}
          />
        </div>

        <div className="auth-panel-enter relative z-10 mx-auto w-full max-w-[400px]">
          {/* Mobile / Tablet Compact Brand Header */}
          <div className="mb-5 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-sm ring-1 ring-[#7C3AED]/20">
              <ChatMateLogo
                variant="light"
                alt="ChatMate CRM"
                className="h-full w-full"
              />
            </div>
            <div>
              <div className="text-sm font-bold text-[#18181B]">ChatMate CRM</div>
              <div className="text-xs text-zinc-500">by Vertexia</div>
            </div>
          </div>

          {badge && (
            <div className="auth-stagger-1 mb-2.5 inline-flex items-center gap-2 rounded-full bg-[#F6F5F9] px-3 py-1 text-xs font-medium text-[#7C3AED] ring-1 ring-[#7C3AED]/15">
              <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
              <span>{badge}</span>
            </div>
          )}

          <div className="auth-stagger-1 mb-5">
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#18181B]">
              {title}
            </h1>
            <p className="mt-1.5 text-sm text-zinc-500 leading-relaxed">
              {subtitle}
            </p>
          </div>

          {children}

          <p className="auth-stagger-5 mt-5 text-center text-xs text-zinc-400">
            ChatMate CRM by Vertexia ·{" "}
            <Link
              href="/privacy"
              className="text-zinc-500 underline underline-offset-4 hover:text-[#7C3AED] transition-colors"
            >
              Privacy Policy
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

interface AuthInputShellProps {
  icon: React.ReactNode;
  children: React.ReactNode;
  rightSlot?: React.ReactNode;
}

export function AuthInputShell({
  icon,
  children,
  rightSlot,
}: AuthInputShellProps) {
  return (
    <div className="group flex h-11 w-full items-center gap-3 rounded-xl border border-transparent bg-[#F6F5F9] px-3.5 transition-all duration-200 focus-within:border-[#7C3AED] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#7C3AED]/10">
      <span className="shrink-0 text-zinc-400 transition-colors group-focus-within:text-[#7C3AED]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {rightSlot}
    </div>
  );
}

interface AuthPasswordFieldProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  icon: React.ReactNode;
}

export function AuthPasswordField({
  icon,
  className = "",
  ...props
}: AuthPasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <AuthInputShell
      icon={icon}
      rightSlot={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold tracking-wide text-[#4C1D95] hover:bg-[#7C3AED]/10 hover:text-[#7C3AED] transition-colors"
        >
          {visible ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              <span>HIDE</span>
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              <span>SHOW</span>
            </>
          )}
        </button>
      }
    >
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`w-full bg-transparent text-sm text-[#18181B] placeholder:text-zinc-400 focus:outline-none ${className}`}
      />
    </AuthInputShell>
  );
}
