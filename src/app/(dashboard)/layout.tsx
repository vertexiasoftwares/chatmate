import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "./dashboard-shell";
import { getCurrentAccount, UnauthorizedError } from "@/lib/auth/account";
import { getAccountSubscriptionState } from "@/lib/subscriptions/guard";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  try {
    const ctx = await getCurrentAccount();
    const sub = await getAccountSubscriptionState(ctx.accountId);
    if (
      sub.effectiveStatus === "pending_payment" ||
      sub.effectiveStatus === "suspended"
    ) {
      redirect("/subscription-required");
    }
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      redirect("/login");
    }
    throw err;
  }

  return <DashboardShell>{children}</DashboardShell>;
}
