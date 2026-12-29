'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface AuditRow {
  id: string;
  admin_email: string;
  business_name: string;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

const ACTIONS = [
  'all',
  'payment_approved',
  'payment_rejected',
  'subscription_activated',
  'subscription_extended',
  'plan_changed',
  'manual_extension_granted',
  'subscription_suspended',
  'subscription_reactivated',
  'plan_updated',
  'payment_method_updated',
];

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

export default function AdminAuditLogsPage() {
  const [action, setAction] = useState('all');
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (action !== 'all') params.set('action', action);
    const res = await fetch(`/api/admin/audit-logs?${params.toString()}`);
    if (res.ok) {
      const j = await res.json();
      setLogs(j.logs ?? []);
    }
    setLoading(false);
  }, [action]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Administrative Audit Logs</h1>
          <p className="text-sm text-muted-foreground">
            Read-only history of Vertexia platform administrative actions (Asia/Karachi).
          </p>
        </div>
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm"
        >
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a === 'all' ? 'All actions' : a.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Audit Trail ({logs.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {loading ? (
            <p className="text-muted-foreground">Loading audit logs...</p>
          ) : logs.length === 0 ? (
            <p className="text-muted-foreground">No matching audit logs.</p>
          ) : (
            logs.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{l.action.replace(/_/g, ' ')}</Badge>
                    <span className="font-medium text-foreground">{l.business_name}</span>
                    <span className="text-muted-foreground">by {l.admin_email}</span>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {JSON.stringify(l.metadata)}
                  </div>
                </div>
                <span className="text-muted-foreground">{fmtKarachi(l.created_at)}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
