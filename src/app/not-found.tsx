import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChatMateLogo } from "@/components/brand/chatmate-logo";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md border-border bg-card text-center">
        <CardHeader className="items-center">
          <ChatMateLogo
            alt="ChatMate CRM"
            className="mb-2 h-12 w-12 rounded-xl"
          />
          <CardTitle className="text-xl">Page not found</CardTitle>
          <CardDescription>
            The page you requested could not be found in ChatMate CRM by Vertexia.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center gap-3">
          <Link href="/dashboard">
            <Button>Go to Dashboard</Button>
          </Link>
          <Link href="/login">
            <Button variant="outline">Sign in</Button>
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
