'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface BusinessRow {
  id: string;
  name: string;
  business_phone: string | null;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
  plan_id: string | null;
  subscription_status: string;
  expires_at: string | null;
  whatsapp_status: string;
}

function fmtKarachi(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default function AdminBusinessesPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [planId, setPlanId] = useState('all');
  const [rows, setRows] = useState<BusinessRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (status !== 'all') params.set('status', status);
    if (planId !== 'all') params.set('plan_id', planId);
    const res = await fetch(`/api/admin/businesses?${params.toString()}`);
    if (res.ok) {
      const j = await res.json();
      setRows(j.businesses ?? []);
    }
    setLoading(false);
  }, [q, status, planId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Businesses</h1>
        <p className="text-sm text-muted-foreground">
          Registered customer workspaces. Private conversations, contacts, media, and API/AI keys are excluded.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Input
          placeholder="Search business, owner, email, or phone..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm"
        >
          <option value="all">All statuses</option>
          <option value="pending_payment">Pending payment</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="suspended">Suspended</option>
        </select>
        <select
          value={planId}
          onChange={(e) => setPlanId(e.target.value)}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm"
        >
          <option value="all">All plans</option>
          <option value="starter">Starter</option>
          <option value="business">Business</option>
        </select>
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Workspaces ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {loading ? (
            <p className="text-muted-foreground">Loading...</p>
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground">No matching businesses.</p>
          ) : (
            rows.map((b) => (
              <Link
                key={b.id}
                href={`/admin/businesses/${b.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3 hover:bg-muted/50"
              >
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-foreground">{b.name}</div>
                  <div className="text-muted-foreground">
                    Owner: {b.owner_name ?? '—'} ({b.owner_email ?? '—'}) · {b.business_phone ?? 'No phone'}
                  </div>
                  <div className="text-muted-foreground">
                    Registered: {fmtKarachi(b.created_at)} · WhatsApp: {b.whatsapp_status}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="capitalize">
                    {b.plan_id ?? 'No plan'}
                  </Badge>
                  <Badge
                    variant={
                      b.subscription_status === 'active'
                        ? 'default'
                        : b.subscription_status === 'suspended'
                          ? 'destructive'
                          : 'secondary'
                    }
                  >
                    {b.subscription_status}
                  </Badge>
                  <span className="text-muted-foreground">Exp: {fmtKarachi(b.expires_at)}</span>
                </div>
              </Link>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
