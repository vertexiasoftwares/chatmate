'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface SubRow {
  account_id: string;
  business_name: string;
  business_phone: string | null;
  plan_id: string | null;
  effective_status: string;
  expires_at: string | null;
  suspension_reason: string | null;
}

interface PlanOption {
  id: string;
  name: string;
}

function fmtKarachi(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default function AdminSubscriptionsPage() {
  const [subs, setSubs] = useState<SubRow[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});
  const [planMap, setPlanMap] = useState<Record<string, string>>({});
  const [daysMap, setDaysMap] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/subscriptions');
    if (res.ok) {
      const j = await res.json();
      setSubs(j.subscriptions ?? []);
      setPlans(j.plans ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (
    accountId: string,
    payload: Record<string, unknown>,
    confirmText: string
  ) => {
    if (!window.confirm(confirmText)) return;
    setFeedback(null);
    setBusyId(accountId);
    try {
      const res = await fetch(`/api/admin/subscriptions/${accountId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) {
        setFeedback(j.error || 'Operation failed');
        return;
      }
      setFeedback('Subscription updated and audited.');
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Subscription Management</h1>
        <p className="text-sm text-muted-foreground">
          Suspend, reactivate, assign plans, or grant documented manual extensions.
        </p>
      </div>

      {feedback && (
        <div className="rounded-md border border-border bg-muted/50 p-3 text-sm">{feedback}</div>
      )}

      <div className="space-y-3">
        {subs.map((s) => {
          const selectedPlan = planMap[s.account_id] ?? s.plan_id ?? plans[0]?.id ?? 'starter';
          const reason = reasonMap[s.account_id] ?? '';
          const daysRaw = daysMap[s.account_id] ?? '';
          const parsedDays = daysRaw.trim() ? Number.parseInt(daysRaw, 10) : null;

          return (
            <Card key={s.account_id} className="border-border bg-card">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <div>
                  <CardTitle className="text-base">{s.business_name}</CardTitle>
                  <div className="text-xs text-muted-foreground">
                    Plan: {s.plan_id ?? 'None'} · Expires: {fmtKarachi(s.expires_at)}
                  </div>
                </div>
                <Badge
                  variant={
                    s.effective_status === 'active'
                      ? 'default'
                      : s.effective_status === 'suspended'
                        ? 'destructive'
                        : 'secondary'
                  }
                >
                  {s.effective_status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {s.suspension_reason && (
                  <div className="text-destructive">Suspension reason: {s.suspension_reason}</div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    placeholder="Documented reason (required for suspend / extension)"
                    value={reason}
                    onChange={(e) =>
                      setReasonMap((prev) => ({ ...prev, [s.account_id]: e.target.value }))
                    }
                    className="max-w-xs"
                  />
                  <select
                    value={selectedPlan}
                    onChange={(e) =>
                      setPlanMap((prev) => ({ ...prev, [s.account_id]: e.target.value }))
                    }
                    className="rounded-md border border-border bg-background px-2.5 py-2 text-xs"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min={0}
                    placeholder="+Days (optional)"
                    value={daysRaw}
                    onChange={(e) =>
                      setDaysMap((prev) => ({ ...prev, [s.account_id]: e.target.value }))
                    }
                    className="w-28"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === s.account_id}
                    onClick={() =>
                      void runAction(
                        s.account_id,
                        {
                          action: 'assign_plan',
                          plan_id: selectedPlan,
                          duration_days: parsedDays,
                          reason,
                        },
                        `Assign plan '${selectedPlan}' to ${s.business_name}?`
                      )
                    }
                  >
                    Assign / Extend
                  </Button>
                  {s.effective_status !== 'suspended' ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busyId === s.account_id || reason.trim().length < 3}
                      onClick={() =>
                        void runAction(
                          s.account_id,
                          { action: 'suspend', reason },
                          `Suspend ${s.business_name}?`
                        )
                      }
                    >
                      Suspend
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busyId === s.account_id}
                      onClick={() =>
                        void runAction(
                          s.account_id,
                          { action: 'reactivate' },
                          `Reactivate ${s.business_name}?`
                        )
                      }
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
