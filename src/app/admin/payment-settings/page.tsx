'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface MethodRow {
  method: 'bank_transfer' | 'jazzcash' | 'easypaisa';
  label: string;
  is_enabled: boolean;
  account_title: string | null;
  account_number: string | null;
  iban: string | null;
  bank_name: string | null;
  instructions: string | null;
}

export default function AdminPaymentSettingsPage() {
  const [methods, setMethods] = useState<MethodRow[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/payment-settings')
      .then((r) => r.json())
      .then((j) => setMethods(j.methods ?? []));
  }, []);

  const updateField = <K extends keyof MethodRow>(
    method: MethodRow['method'],
    key: K,
    val: MethodRow[K]
  ) => {
    setMethods((prev) => prev.map((m) => (m.method === method ? { ...m, [key]: val } : m)));
  };

  const saveMethod = async (m: MethodRow) => {
    setFeedback(null);
    setSaving(m.method);
    try {
      const res = await fetch('/api/admin/payment-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(m),
      });
      const j = await res.json();
      if (!res.ok) {
        setFeedback(j.error || 'Failed to save');
        return;
      }
      setFeedback(`Updated ${m.label} receiving configuration.`);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Payment Receiving Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configure receiving accounts shown to customers during manual checkout. Never enter banking passwords, PINs, or OTPs.
        </p>
      </div>

      {feedback && (
        <div className="rounded-md border border-border bg-muted/50 p-3 text-sm">{feedback}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {methods.map((m) => (
          <Card key={m.method} className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">{m.label}</CardTitle>
              <CardDescription>{m.is_enabled ? 'Enabled in checkout' : 'Disabled'}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={m.is_enabled}
                  onChange={(e) => updateField(m.method, 'is_enabled', e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>Enable for customer checkout</span>
              </label>

              {m.method === 'bank_transfer' && (
                <div className="space-y-1">
                  <Label>Bank Name</Label>
                  <Input
                    value={m.bank_name ?? ''}
                    onChange={(e) => updateField(m.method, 'bank_name', e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1">
                <Label>Account Title</Label>
                <Input
                  value={m.account_title ?? ''}
                  onChange={(e) => updateField(m.method, 'account_title', e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label>
                  {m.method === 'bank_transfer' ? 'Account Number' : 'Receiving Mobile Number'}
                </Label>
                <Input
                  value={m.account_number ?? ''}
                  onChange={(e) => updateField(m.method, 'account_number', e.target.value)}
                />
              </div>

              {m.method === 'bank_transfer' && (
                <div className="space-y-1">
                  <Label>IBAN (optional)</Label>
                  <Input
                    value={m.iban ?? ''}
                    onChange={(e) => updateField(m.method, 'iban', e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1">
                <Label>Instructions</Label>
                <Input
                  value={m.instructions ?? ''}
                  onChange={(e) => updateField(m.method, 'instructions', e.target.value)}
                />
              </div>

              <Button
                size="sm"
                disabled={saving === m.method}
                onClick={() => void saveMethod(m)}
              >
                {saving === m.method ? 'Saving...' : 'Save Configuration'}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
