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
      <main className="flex min-h-dvh items-center justify-center bg-[#F8F7FC] p-6 text-[#18181B]">
        <Card className="w-full max-w-md border-zinc-200 bg-white shadow-sm">
          <CardHeader>
            <CardTitle className="text-[#18181B]">Platform Administrator Access Required</CardTitle>
            <CardDescription className="text-zinc-500">
              Signed in as {auth.email ?? 'customer user'}. Customer workspace accounts do not have Vertexia platform administrator privileges.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Link href="/dashboard">
              <Button variant="outline" className="border-zinc-200 text-[#18181B] hover:bg-[#F6F5F9]">
                Back to Workspace
              </Button>
            </Link>
            <Link href="/login?next=/admin">
              <Button className="bg-[#7C3AED] text-white hover:bg-[#6D28D9]">
                Switch Account
              </Button>
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return <AdminShell adminEmail={auth.ctx.email}>{children}</AdminShell>;
}
