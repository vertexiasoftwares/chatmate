'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  Building2,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Package,
  ScrollText,
  UserCog,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ChatMateLogo } from '@/components/brand/chatmate-logo';

const VERTEXIA_ADMIN_THEME: CSSProperties = {
  colorScheme: 'light',
  ['--background' as string]: '#F8F7FC',
  ['--foreground' as string]: '#18181B',
  ['--card' as string]: '#FFFFFF',
  ['--card-2' as string]: '#F6F5F9',
  ['--card-foreground' as string]: '#18181B',
  ['--popover' as string]: '#FFFFFF',
  ['--popover-foreground' as string]: '#18181B',
  ['--secondary' as string]: '#F4F4F5',
  ['--secondary-foreground' as string]: '#18181B',
  ['--muted' as string]: '#F4F4F5',
  ['--muted-foreground' as string]: '#52525B',
  ['--accent' as string]: '#F3E8FF',
  ['--accent-foreground' as string]: '#4C1D95',
  ['--destructive' as string]: '#DC2626',
  ['--border' as string]: '#E4E4E7',
  ['--input' as string]: '#E4E4E7',
  ['--primary' as string]: '#7C3AED',
  ['--primary-foreground' as string]: '#FFFFFF',
  ['--primary-hover' as string]: '#6D28D9',
  ['--primary-soft' as string]: 'rgba(124, 58, 237, 0.10)',
  ['--primary-soft-2' as string]: 'rgba(124, 58, 237, 0.18)',
  ['--ring' as string]: '#7C3AED',
  ['--status-good' as string]: '#15803D',
  ['--status-warning' as string]: '#B45309',
  ['--status-serious' as string]: '#C2410C',
  ['--status-critical' as string]: '#B91C1C',
};

const NAV_ITEMS = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/businesses', label: 'Businesses', icon: Building2 },
  { href: '/admin/payments', label: 'Payments', icon: CreditCard },
  { href: '/admin/subscriptions', label: 'Subscriptions', icon: FileCheck2 },
  { href: '/admin/plans', label: 'Plans', icon: Package },
  { href: '/admin/payment-settings', label: 'Payment Settings', icon: Wallet },
  { href: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
  { href: '/admin/account', label: 'Admin Account', icon: UserCog },
];

export function AdminShell({
  adminEmail,
  children,
}: {
  adminEmail: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push('/login?next=/admin');
  };

  return (
    <div
      style={VERTEXIA_ADMIN_THEME}
      className="flex min-h-dvh bg-[#F8F7FC] text-[#18181B]"
    >
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200/80 bg-white lg:flex">
        <div className="h-1 w-full bg-gradient-to-r from-[#4C1D95] via-[#7C3AED] to-[#A78BFA]" />
        <div className="flex items-center gap-3 border-b border-zinc-100 px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-sm ring-1 ring-[#7C3AED]/20">
            <ChatMateLogo
              variant="light"
              alt="ChatMate CRM"
              className="h-full w-full"
            />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-[#18181B] leading-tight">
              ChatMate Admin
            </div>
            <div className="text-[11px] font-medium text-[#7C3AED]">
              Vertexia Platform
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                  active
                    ? 'bg-[#7C3AED] text-white shadow-sm shadow-[#7C3AED]/20'
                    : 'text-zinc-600 hover:bg-[#F6F5F9] hover:text-[#18181B]'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-zinc-100 p-3">
          <Link
            href="/admin/account"
            className="mb-2 block rounded-xl bg-[#F6F5F9] px-3 py-2 transition-colors hover:bg-[#F3E8FF]/60"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#7C3AED]">
              Signed in as
            </div>
            <div className="truncate text-xs font-medium text-[#18181B]">
              {adminEmail ?? 'Platform Admin'}
            </div>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start rounded-xl text-zinc-600 hover:bg-red-50 hover:text-red-600"
            onClick={handleSignOut}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Desktop Top Header */}
        <header className="hidden items-center justify-between border-b border-zinc-200/80 bg-white/90 px-6 py-3 backdrop-blur-sm lg:flex">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F6F5F9] px-3 py-1 text-xs font-semibold text-[#7C3AED] ring-1 ring-[#7C3AED]/15">
              <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
              Vertexia Super Admin
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/admin/account"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:border-[#7C3AED]/40 hover:text-[#7C3AED] transition-colors"
            >
              <UserCog className="h-3.5 w-3.5" />
              Account &amp; Password
            </Link>
          </div>
        </header>

        {/* Mobile / Tablet Header */}
        <header className="border-b border-zinc-200/80 bg-white lg:hidden">
          <div className="h-1 w-full bg-gradient-to-r from-[#4C1D95] via-[#7C3AED] to-[#A78BFA]" />
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg shadow-sm ring-1 ring-[#7C3AED]/20">
                <ChatMateLogo
                  variant="light"
                  alt="ChatMate CRM"
                  className="h-full w-full"
                />
              </div>
              <span className="text-sm font-bold text-[#18181B]">
                ChatMate Admin
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 rounded-lg text-xs text-zinc-600 hover:bg-red-50 hover:text-red-600"
              onClick={handleSignOut}
            >
              <LogOut className="mr-1.5 h-3.5 w-3.5" />
              Sign out
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5 px-4 pb-3">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === '/admin'
                  ? pathname === '/admin'
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[#7C3AED] text-white'
                      : 'bg-[#F6F5F9] text-zinc-600 hover:text-[#18181B]'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
