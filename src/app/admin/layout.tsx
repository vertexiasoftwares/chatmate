import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPlatformAdminStatus } from '@/lib/admin/auth';
import { AdminShell } from '@/components/admin/admin-shell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Vertexia Platform Admin — ChatMate CRM',
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getPlatformAdminStatus();

  if (auth.status === 'unauthenticated') {
    redirect('/login?next=/admin');
  }

  if (auth.status === 'forbidden') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md border-border bg-card">
          <CardHeader>
            <CardTitle>Platform Administrator Access Required</CardTitle>
            <CardDescription>
              Signed in as {auth.email ?? 'customer user'}. Customer workspace accounts do not have Vertexia platform administrator privileges.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Link href="/dashboard">
              <Button variant="outline">Back to Workspace</Button>
            </Link>
            <Link href="/login?next=/admin">
              <Button>Switch Account</Button>
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return <AdminShell adminEmail={auth.ctx.email}>{children}</AdminShell>;
}
