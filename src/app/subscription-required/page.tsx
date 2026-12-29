import { redirect } from "next/navigation";
import { getCurrentAccount, UnauthorizedError } from "@/lib/auth/account";
import { SubscriptionRequiredClient } from "./client";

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
    <main className="min-h-screen bg-background">
      <SubscriptionRequiredClient />
    </main>
  );
}
