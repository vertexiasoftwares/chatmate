"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChatMateLogo } from "@/components/brand/chatmate-logo";

export default function GlobalAppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md border-border bg-card text-center">
        <CardHeader className="items-center">
          <ChatMateLogo
            alt="ChatMate CRM"
            className="mb-2 h-12 w-12 rounded-xl"
          />
          <CardTitle className="text-xl">Something went wrong</CardTitle>
          <CardDescription>
            ChatMate CRM by Vertexia encountered an unexpected error. You can try again or return to your workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center gap-3">
          <Button onClick={() => reset()}>Try again</Button>
          <Link href="/dashboard">
            <Button variant="outline">Go to Dashboard</Button>
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
