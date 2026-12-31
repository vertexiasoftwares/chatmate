import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChatMateLogo } from "@/components/brand/chatmate-logo";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy for ChatMate CRM by Vertexia.",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-background px-4 py-12 text-foreground">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ChatMateLogo
              alt="ChatMate CRM"
              className="h-10 w-10 rounded-xl"
            />
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Privacy Policy</h1>
              <p className="text-sm text-muted-foreground">ChatMate CRM by Vertexia</p>
            </div>
          </div>
          <Link href="/login">
            <Button variant="outline" size="sm">Sign in</Button>
          </Link>
        </div>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">1. Platform Overview & Workspace Isolation</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              ChatMate CRM is a commercial multi-tenant WhatsApp Business CRM operated by Vertexia. Each business
              workspace is logically isolated in our database and file storage so customer contacts, conversations,
              templates, and media remain accessible only to authorized members of that workspace.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">2. Data We Process</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              We store account registration details (name, email, business name, business phone), subscription and manual
              payment verification records (transaction references and private payment proofs), and CRM data entered or
              received through each business&apos;s connected WhatsApp Business Cloud API credentials.
            </p>
            <p>
              Sensitive customer credentials such as WhatsApp access tokens and optional customer-supplied AI API keys
              are encrypted at rest before storage.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">3. WhatsApp Messaging & Opt-Out Compliance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Each business connects and manages its own Meta WhatsApp Business Account. ChatMate CRM records explicit
              marketing consent and honors inbound opt-out requests (such as STOP, UNSUBSCRIBE, and OPT OUT) by
              suppressing future promotional broadcasts.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">4. Contact & Data Requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              For privacy inquiries, data deletion requests, or platform support, contact Vertexia at{" "}
              <a href="mailto:vertexia.agency@gmail.com" className="text-foreground underline underline-offset-4">
                vertexia.agency@gmail.com
              </a>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
