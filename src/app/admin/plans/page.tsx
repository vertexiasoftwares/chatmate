'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface PlanRow {
  id: string;
  name: string;
  monthly_price_pkr: number;
  duration_days: number;
  assisted_setup_fee_pkr: number;
  max_team_members: number;
  max_contacts: number;
  max_monthly_broadcast_recipients: number;
  media_allowance_bytes: number;
  feature_shared_inbox: boolean;
  feature_sales_pipelines: boolean;
  feature_basic_automations: boolean;
  feature_advanced_flows: boolean;
  feature_ai_assistant: boolean;
  feature_developer_api: boolean;
  is_available: boolean;
}

export default function AdminPlansPage() {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/plans')
      .then((r) => r.json())
      .then((j) => setPlans(j.plans ?? []));
  }, []);

  const updateField = <K extends keyof PlanRow>(id: string, key: K, val: PlanRow[K]) => {
    setPlans((prev) => prev.map((p) => (p.id === id ? { ...p, [key]: val } : p)));
  };

  const savePlan = async (plan: PlanRow) => {
    setFeedback(null);
    setSavingId(plan.id);
    try {
      const res = await fetch('/api/admin/plans', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan),
      });
      const j = await res.json();
      if (!res.ok) {
        setFeedback(j.error || 'Failed to update plan');
        return;
      }
      setFeedback(`Saved plan '${plan.name}'. Existing active snapshots remain preserved.`);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pricing Package Management</h1>
        <p className="text-sm text-muted-foreground">
          Edits apply to future purchases only; existing customer entitlement and price snapshots are preserved.
        </p>
      </div>

      {feedback && (
        <div className="rounded-md border border-border bg-muted/50 p-3 text-sm">{feedback}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {plans.map((p) => (
          <Card key={p.id} className="border-border bg-card">
            <CardHeader>
              <CardTitle>{p.name} ({p.id})</CardTitle>
              <CardDescription>Integer PKR pricing and plan limits</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Name</Label>
                  <Input
                    value={p.name}
                    onChange={(e) => updateField(p.id, 'name', e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Monthly Price (PKR)</Label>
                  <Input
                    type="number"
                    value={p.monthly_price_pkr}
                    onChange={(e) => updateField(p.id, 'monthly_price_pkr', Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Duration (days)</Label>
                  <Input
                    type="number"
                    value={p.duration_days}
                    onChange={(e) => updateField(p.id, 'duration_days', Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Assisted Setup Fee (PKR)</Label>
                  <Input
                    type="number"
                    value={p.assisted_setup_fee_pkr}
                    onChange={(e) => updateField(p.id, 'assisted_setup_fee_pkr', Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Team Members</Label>
                  <Input
                    type="number"
                    value={p.max_team_members}
                    onChange={(e) => updateField(p.id, 'max_team_members', Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Contacts</Label>
                  <Input
                    type="number"
                    value={p.max_contacts}
                    onChange={(e) => updateField(p.id, 'max_contacts', Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Monthly Broadcast Slots</Label>
                  <Input
                    type="number"
                    value={p.max_monthly_broadcast_recipients}
                    onChange={(e) =>
                      updateField(p.id, 'max_monthly_broadcast_recipients', Number(e.target.value))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Media Allowance (Bytes)</Label>
                  <Input
                    type="number"
                    value={p.media_allowance_bytes}
                    onChange={(e) => updateField(p.id, 'media_allowance_bytes', Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ['feature_shared_inbox', 'Shared Inbox'],
                    ['feature_sales_pipelines', 'Sales Pipelines'],
                    ['feature_basic_automations', 'Basic Automations'],
                    ['feature_advanced_flows', 'Advanced Flows'],
                    ['feature_ai_assistant', 'AI Assistant (BYOK)'],
                    ['feature_developer_api', 'Developer API'],
                    ['is_available', 'Available for New Purchases'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={p[key]}
                      onChange={(e) => updateField(p.id, key, e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <Button
                size="sm"
                disabled={savingId === p.id}
                onClick={() => void savePlan(p)}
              >
                {savingId === p.id ? 'Saving...' : 'Save Plan'}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
