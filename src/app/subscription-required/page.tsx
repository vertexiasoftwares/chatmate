import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentAccount, UnauthorizedError } from "@/lib/auth/account";
import { SubscriptionRequiredClient } from "./client";
import { ChatMateLogo } from "@/components/brand/chatmate-logo";

/**
 * Scoped Vertexia white-and-purple light theme tokens for /subscription-required.
 * Applied locally to this route wrapper so the CRM's global dark/light theme
 * preferences in localStorage and <html> remain completely untouched.
 */
const VERTEXIA_LIGHT_THEME: CSSProperties = {
  colorScheme: "light",
  ["--background" as string]: "#FFFFFF",
  ["--foreground" as string]: "#18181B",
  ["--card" as string]: "#F6F5F9",
  ["--card-2" as string]: "#FFFFFF",
  ["--card-foreground" as string]: "#18181B",
  ["--popover" as string]: "#FFFFFF",
  ["--popover-foreground" as string]: "#18181B",
  ["--secondary" as string]: "#F4F4F5",
  ["--secondary-foreground" as string]: "#18181B",
  ["--muted" as string]: "#F4F4F5",
  ["--muted-foreground" as string]: "#52525B",
  ["--accent" as string]: "#F3E8FF",
  ["--accent-foreground" as string]: "#4C1D95",
  ["--destructive" as string]: "#DC2626",
  ["--border" as string]: "#E4E4E7",
  ["--input" as string]: "#E4E4E7",
  ["--primary" as string]: "#7C3AED",
  ["--primary-foreground" as string]: "#FFFFFF",
  ["--primary-hover" as string]: "#6D28D9",
  ["--primary-soft" as string]: "rgba(124, 58, 237, 0.10)",
  ["--primary-soft-2" as string]: "rgba(124, 58, 237, 0.18)",
  ["--ring" as string]: "#7C3AED",
  ["--status-good" as string]: "#15803D",
  ["--status-warning" as string]: "#B45309",
  ["--status-serious" as string]: "#C2410C",
  ["--status-critical" as string]: "#B91C1C",
};

export default async function SubscriptionRequiredPage() {
  try {
    await getCurrentAccount();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      redirect("/login");
    }
    throw err;
  }

  return (
    <main
      style={VERTEXIA_LIGHT_THEME}
      className="min-h-dvh bg-[#FFFFFF] text-[#18181B]"
    >
      {/* Subtle Vertexia top accent bar */}
      <div className="h-1 w-full bg-gradient-to-r from-[#4C1D95] via-[#7C3AED] to-[#A78BFA]" />

      {/* Clean Vertexia Brand Header */}
      <header className="border-b border-zinc-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-sm ring-1 ring-[#7C3AED]/20">
              <ChatMateLogo
                variant="light"
                alt="ChatMate CRM"
                className="h-full w-full"
              />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-[#18181B]">
                ChatMate CRM
              </div>
              <div className="text-[11px] font-medium text-zinc-500">
                by Vertexia · Workspace Billing & Access
              </div>
            </div>
          </div>

          <Link
            href="/privacy"
            className="text-xs font-medium text-zinc-500 hover:text-[#7C3AED] transition-colors"
          >
            Privacy Policy
          </Link>
        </div>
      </header>

      <SubscriptionRequiredClient />
    </main>
  );
}
