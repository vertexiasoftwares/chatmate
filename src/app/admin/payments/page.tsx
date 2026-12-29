'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertTriangle, ExternalLink } from 'lucide-react';

interface AdminPaymentRow {
  id: string;
  account_id: string;
  business_name: string;
  business_phone: string | null;
  owner_name: string | null;
  owner_email: string | null;
  plan_id: string;
  plan_price_snapshot_pkr: number;
  assisted_setup_fee_pkr: number;
  amount_pkr: number;
  payment_method: string;
  payment_reference: string;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string | null;
  submitted_at: string;
  cross_business_duplicate: boolean;
  signed_proof_url: string | null;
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

export default function AdminPaymentsPage() {
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmedMap, setConfirmedMap] = useState<Record<string, boolean>>({});
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/admin/payments?status=${statusFilter}`);
    if (res.ok) {
      const j = await res.json();
      setPayments(j.payments ?? []);
    }
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReview = async (id: string, action: 'approve' | 'reject') => {
    setFeedback(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/payments/${id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'approve'
            ? { action: 'approve', confirmed_verified: Boolean(confirmedMap[id]) }
            : { action: 'reject', reason: rejectReasonMap[id] ?? '' }
        ),
      });
      const j = await res.json();
      if (!res.ok) {
        setFeedback(j.error || 'Action failed');
        return;
      }
      setFeedback(action === 'approve' ? 'Payment approved and workspace updated.' : 'Payment rejected.');
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Payment Verification Queue</h1>
          <p className="text-sm text-muted-foreground">
            Verify manual PKR transfers against bank/wallet statements before approving.
          </p>
        </div>
        <div className="flex gap-2">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((s) => (
            <Button
              key={s}
              size="sm"
              variant={statusFilter === s ? 'default' : 'outline'}
              onClick={() => setStatusFilter(s)}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </Button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="rounded-md border border-border bg-muted/50 p-3 text-sm">{feedback}</div>
      )}

      {loading ? (
        <div className="text-sm text-muted-foreground">Loading payments...</div>
      ) : payments.length === 0 ? (
        <div className="text-sm text-muted-foreground">No payments in this queue.</div>
      ) : (
        <div className="space-y-4">
          {payments.map((p) => (
            <Card key={p.id} className="border-border bg-card">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{p.business_name}</CardTitle>
                  <CardDescription>
                    {p.owner_name ?? '—'} ({p.owner_email ?? '—'}) · {p.business_phone ?? 'No phone'}
                  </CardDescription>
                </div>
                <Badge
                  variant={
                    p.status === 'approved'
                      ? 'default'
                      : p.status === 'rejected'
                        ? 'destructive'
                        : 'secondary'
                  }
                >
                  {p.status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {p.cross_business_duplicate && (
                  <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Suspicious duplicate: this transaction reference + method appears on another business account.
                  </div>
                )}

                <div className="grid gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <div className="text-muted-foreground">Package</div>
                    <div className="font-medium capitalize">{p.plan_id}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Plan Fee</div>
                    <div className="font-medium">PKR {p.plan_price_snapshot_pkr.toLocaleString('en-PK')}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Setup Fee</div>
                    <div className="font-medium">PKR {p.assisted_setup_fee_pkr.toLocaleString('en-PK')}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Expected Total</div>
                    <div className="font-semibold">PKR {p.amount_pkr.toLocaleString('en-PK')}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Method / Reference</div>
                    <div className="font-mono">{p.payment_method} · {p.payment_reference}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Submitted (PKT)</div>
                    <div>{fmtKarachi(p.submitted_at)}</div>
                  </div>
                </div>

                {p.signed_proof_url && (
                  <div>
                    <a
                      href={p.signed_proof_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-primary underline"
                    >
                      View private payment proof (5-min signed URL)
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}

                {p.status === 'rejected' && p.rejection_reason && (
                  <div className="text-xs text-destructive">
                    Rejection reason: {p.rejection_reason}
                  </div>
                )}

                {p.status === 'pending' && (
                  <div className="space-y-3 border-t border-border pt-3">
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={Boolean(confirmedMap[p.id])}
                        onChange={(e) =>
                          setConfirmedMap((prev) => ({ ...prev, [p.id]: e.target.checked }))
                        }
                        className="h-4 w-4 accent-primary"
                      />
                      <span>
                        I confirm I independently verified PKR {p.amount_pkr.toLocaleString('en-PK')} ({p.payment_reference}) in Vertexia&apos;s bank/wallet records.
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        disabled={busyId === p.id || !confirmedMap[p.id]}
                        onClick={() => void handleReview(p.id, 'approve')}
                      >
                        Approve & Activate
                      </Button>
                      <Input
                        placeholder="Rejection reason..."
                        value={rejectReasonMap[p.id] ?? ''}
                        onChange={(e) =>
                          setRejectReasonMap((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        className="max-w-xs"
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busyId === p.id || (rejectReasonMap[p.id] ?? '').trim().length < 3}
                        onClick={() => void handleReview(p.id, 'reject')}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
