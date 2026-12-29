'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface OverviewData {
  metrics: {
    total_businesses: number;
    active_subscriptions: number;
    pending_subscriptions: number;
    expired_subscriptions: number;
    suspended_businesses: number;
    pending_payments: number;
    approved_payments: number;
    monthly_subscription_revenue_pkr: number;
    monthly_setup_revenue_pkr: number;
    monthly_total_revenue_pkr: number;
    starter_active: number;
    business_active: number;
  };
  recent_registrations: Array<{
    id: string;
    name: string;
    business_phone: string | null;
    created_at: string;
  }>;
  recent_audit_logs: Array<{
    id: string;
    action: string;
    account_name: string | null;
    created_at: string;
  }>;
}

function fmtPkr(n: number) {
  return `PKR ${n.toLocaleString('en-PK')}`;
}

function fmtKarachi(iso: string) {
  return new Date(iso).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/overview')
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) setError(j.error || 'Failed to load metrics');
        else setData(j);
      })
      .catch(() => setError('Failed to load metrics'));
  }, []);

  if (error) {
    return <div className="text-sm text-destructive">{error}</div>;
  }
  if (!data) {
    return <div className="text-sm text-muted-foreground">Loading platform metrics...</div>;
  }

  const m = data.metrics;
  const statCards = [
    { label: 'Total Registered Businesses', value: m.total_businesses },
    { label: 'Active Subscriptions', value: m.active_subscriptions },
    { label: 'Pending Subscriptions', value: m.pending_subscriptions },
    { label: 'Expired Subscriptions', value: m.expired_subscriptions },
    { label: 'Suspended Businesses', value: m.suspended_businesses },
    { label: 'Pending Payment Submissions', value: m.pending_payments },
    { label: 'Approved Payments (All Time)', value: m.approved_payments },
    { label: 'Active Plan Mix (Starter / Business)', value: `${m.starter_active} / ${m.business_active}` },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Vertexia Platform Overview</h1>
        <p className="text-sm text-muted-foreground">
          Live database metrics for ChatMate CRM by Vertexia (dates in Asia/Karachi).
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((c) => (
          <Card key={c.label} className="border-border bg-card">
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">{c.label}</CardDescription>
              <CardTitle className="text-2xl">{c.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Monthly Verified Gross Payment Revenue</CardTitle>
          <CardDescription>
            Calculated strictly from approved payment submissions in the current Asia/Karachi calendar month (gross receipts, not net profit).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Subscription Revenue</p>
            <p className="text-xl font-semibold">{fmtPkr(m.monthly_subscription_revenue_pkr)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Assisted Setup Fees</p>
            <p className="text-xl font-semibold">{fmtPkr(m.monthly_setup_revenue_pkr)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total Verified Gross Receipts</p>
            <p className="text-xl font-semibold">{fmtPkr(m.monthly_total_revenue_pkr)}</p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Recent Customer Registrations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.recent_registrations.map((b) => (
              <Link
                key={b.id}
                href={`/admin/businesses/${b.id}`}
                className="flex items-center justify-between rounded-md border border-border p-2.5 hover:bg-muted/50"
              >
                <div>
                  <div className="font-medium text-foreground">{b.name}</div>
                  <div className="text-muted-foreground">{b.business_phone ?? 'No phone'}</div>
                </div>
                <span className="text-muted-foreground">{fmtKarachi(b.created_at)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Recent Administrative Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.recent_audit_logs.length === 0 ? (
              <p className="text-muted-foreground">No administrative actions recorded yet.</p>
            ) : (
              data.recent_audit_logs.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between rounded-md border border-border p-2.5"
                >
                  <div>
                    <Badge variant="secondary">{l.action.replace(/_/g, ' ')}</Badge>
                    <span className="ml-2 text-foreground">{l.account_name ?? 'Platform'}</span>
                  </div>
                  <span className="text-muted-foreground">{fmtKarachi(l.created_at)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
