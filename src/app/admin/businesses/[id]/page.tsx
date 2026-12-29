'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface DetailPayload {
  business: {
    id: string;
    name: string;
    business_phone: string | null;
    created_at: string;
    owner_name: string | null;
    owner_email: string | null;
    whatsapp_status: string;
    whatsapp_registered_at: string | null;
  };
  usage: {
    status: string;
    plan_name: string | null;
    expires_at: string | null;
    team_members: { used: number; allowed: number };
    contacts: { used: number; allowed: number };
    broadcast_recipients: { used: number; allowed: number };
    media_storage: { used_bytes: number; allowed_bytes: number };
  };
  payments: Array<{
    id: string;
    plan_id: string;
    amount_pkr: number;
    payment_method: string;
    payment_reference: string;
    status: string;
    submitted_at: string;
  }>;
  history: Array<{
    id: string;
    event_type: string;
    plan_id: string | null;
    status: string;
    recorded_at: string;
  }>;
}

function fmtKarachi(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminBusinessDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<DetailPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/admin/businesses/${params.id}`)
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) setError(j.error || 'Not found');
        else setData(j);
      });
  }, [params.id]);

  if (error) return <div className="text-sm text-destructive">{error}</div>;
  if (!data) return <div className="text-sm text-muted-foreground">Loading business details...</div>;

  const { business: b, usage: u, payments, history } = data;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{b.name}</h1>
          <p className="text-sm text-muted-foreground">
            Owner: {b.owner_name ?? '—'} ({b.owner_email ?? '—'}) · {b.business_phone ?? 'No phone'}
          </p>
        </div>
        <Link href="/admin/businesses">
          <Button variant="outline" size="sm">Back to Businesses</Button>
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Workspace & WhatsApp Status</CardTitle>
            <CardDescription>Registered {fmtKarachi(b.created_at)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subscription</span>
              <Badge>{u.status}</Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Plan</span>
              <span>{u.plan_name ?? 'None'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Expires</span>
              <span>{fmtKarachi(u.expires_at)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">WhatsApp Connection</span>
              <Badge variant="outline">{b.whatsapp_status}</Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Usage & Limits</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Team members</span>
              <span>{u.team_members.used} / {u.team_members.allowed}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Contacts</span>
              <span>{u.contacts.used} / {u.contacts.allowed}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Broadcast slots</span>
              <span>{u.broadcast_recipients.used} / {u.broadcast_recipients.allowed}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Media storage (MB)</span>
              <span>
                {(u.media_storage.used_bytes / 1048576).toFixed(2)} / {(u.media_storage.allowed_bytes / 1048576).toFixed(0)} MB
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Payment History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {payments.length === 0 ? (
              <p className="text-muted-foreground">No payments submitted.</p>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="flex justify-between rounded border border-border p-2">
                  <div>
                    <div className="font-medium capitalize">{p.plan_id} · PKR {p.amount_pkr.toLocaleString('en-PK')}</div>
                    <div className="text-muted-foreground">{p.payment_method} · {p.payment_reference}</div>
                  </div>
                  <Badge variant="secondary">{p.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Subscription History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {history.length === 0 ? (
              <p className="text-muted-foreground">No subscription history.</p>
            ) : (
              history.map((h) => (
                <div key={h.id} className="flex justify-between rounded border border-border p-2">
                  <div>
                    <div className="font-medium">{h.event_type.replace(/_/g, ' ')}</div>
                    <div className="text-muted-foreground">{fmtKarachi(h.recorded_at)}</div>
                  </div>
                  <Badge variant="outline">{h.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
