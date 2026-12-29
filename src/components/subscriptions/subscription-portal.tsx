'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';

interface PlanRow {
  id: string;
  name: string;
  description: string;
  monthly_price_pkr: number;
  duration_days: number;
  assisted_setup_fee_pkr: number;
  max_whatsapp_numbers: number;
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
}

interface PaymentMethodConfig {
  method: 'bank_transfer' | 'jazzcash' | 'easypaisa';
  label: string;
  is_enabled: boolean;
  account_title: string | null;
  account_number: string | null;
  iban: string | null;
  bank_name: string | null;
  instructions: string | null;
}

interface UsageSummary {
  status: 'pending_payment' | 'active' | 'expired' | 'suspended';
  plan_id: string | null;
  plan_name: string | null;
  starts_at: string | null;
  expires_at: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  team_members: { used: number; allowed: number };
  contacts: { used: number; allowed: number };
  broadcast_recipients: {
    used: number;
    allowed: number;
    period_start: string | null;
    period_end: string | null;
  };
  media_storage: { used_bytes: number; allowed_bytes: number };
  features: {
    shared_inbox: boolean;
    sales_pipelines: boolean;
    basic_automations: boolean;
    advanced_flows: boolean;
    ai_assistant: boolean;
    developer_api: boolean;
  };
}

interface PaymentRecord {
  id: string;
  plan_id: string;
  plan_price_snapshot_pkr: number;
  assisted_setup_fee_pkr: number;
  amount_pkr: number;
  currency: string;
  payment_method: string;
  payment_reference: string;
  proof_storage_path: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_at: string | null;
  rejection_reason: string | null;
  submitted_at: string;
}

interface HistoryRecord {
  id: string;
  plan_id: string | null;
  status: string;
  starts_at: string | null;
  expires_at: string | null;
  activated_at: string | null;
  price_snapshot_pkr: number | null;
  event_type: string;
  recorded_at: string;
}

const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const ALLOWED_PROOF_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPkr(amount: number): string {
  return `PKR ${amount.toLocaleString('en-PK')}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-PK', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function remainingDays(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const diff = Date.parse(expiresAt) - Date.now();
  return Math.max(0, Math.ceil(diff / 86400000));
}

function UsageBar({
  label,
  usedText,
  pct,
}: {
  label: string;
  usedText: string;
  pct: number;
}) {
  const clamped = Math.min(100, Math.max(0, pct));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-muted-foreground">{usedText}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function SubscriptionPortal({
  mode,
}: {
  mode: 'onboarding' | 'settings';
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { accountId, accountRole, signOut } = useAuth();
  const canManage = accountRole === 'owner' || accountRole === 'admin';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [methods, setMethods] = useState<PaymentMethodConfig[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [history, setHistory] = useState<HistoryRecord[]>([]);

  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [includeSetup, setIncludeSetup] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<string>('');
  const [reference, setReference] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [showCheckout, setShowCheckout] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [plansRes, usageRes, payRes] = await Promise.all([
        fetch('/api/subscriptions/plans'),
        fetch('/api/account/subscription'),
        fetch('/api/account/payments'),
      ]);

      if (plansRes.ok) {
        const pd = await plansRes.json();
        const loadedPlans: PlanRow[] = pd.plans ?? [];
        const loadedMethods: PaymentMethodConfig[] = pd.payment_methods ?? [];
        setPlans(loadedPlans);
        setMethods(loadedMethods);
        setSelectedPlanId((prev) => prev || loadedPlans[0]?.id || '');
        const firstEnabled = loadedMethods.find((m) => m.is_enabled);
        setSelectedMethod((prev) => prev || firstEnabled?.method || loadedMethods[0]?.method || '');
      }
      if (usageRes.ok) {
        const ud: UsageSummary = await usageRes.json();
        setUsage(ud);
        if (ud.plan_id) setSelectedPlanId((prev) => prev || ud.plan_id || '');
      }
      if (payRes.ok) {
        const payData = await payRes.json();
        setPayments(payData.payments ?? []);
        setHistory(payData.history ?? []);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null;
  const activeMethodConfig = methods.find((m) => m.method === selectedMethod) ?? null;
  const latestPayment = payments[0] ?? null;
  const setupFee = selectedPlan && includeSetup ? selectedPlan.assisted_setup_fee_pkr : 0;
  const totalPkr = selectedPlan ? selectedPlan.monthly_price_pkr + setupFee : 0;

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !selectedPlan || !canManage) return;
    setFormError(null);
    setFormSuccess(null);

    if (!activeMethodConfig || !activeMethodConfig.is_enabled || !activeMethodConfig.account_number) {
      setFormError('This payment method is currently unavailable. Please choose an enabled method.');
      return;
    }
    if (reference.trim().length < 3) {
      setFormError('Please enter a valid transaction reference.');
      return;
    }
    if (proofFile) {
      if (proofFile.size > MAX_PROOF_BYTES) {
        setFormError('Payment proof must be 5 MB or smaller.');
        return;
      }
      if (!ALLOWED_PROOF_TYPES.includes(proofFile.type)) {
        setFormError('Payment proof must be JPEG, PNG, WebP, or PDF.');
        return;
      }
    }

    setSubmitting(true);
    try {
      let proofPath = '';
      if (proofFile && accountId) {
        const ext = proofFile.name.split('.').pop()?.toLowerCase() || 'bin';
        const objectPath = `account-${accountId}/proof-${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from('payment-proofs')
          .upload(objectPath, proofFile, {
            contentType: proofFile.type,
            upsert: false,
          });
        if (upErr) {
          setFormError(`Proof upload failed: ${upErr.message}`);
          return;
        }
        proofPath = objectPath;
      }

      const res = await fetch('/api/account/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan_id: selectedPlan.id,
          payment_method: selectedMethod,
          payment_reference: reference.trim(),
          include_assisted_setup: includeSetup,
          proof_storage_path: proofPath || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || 'Could not submit payment.');
        return;
      }

      setReference('');
      setProofFile(null);
      setIncludeSetup(false);
      setShowCheckout(false);
      setFormSuccess('Payment submitted for Vertexia verification.');
      await loadData(true);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center text-sm text-muted-foreground">
        Loading ChatMate CRM subscription details...
      </div>
    );
  }

  const status = usage?.status ?? 'pending_payment';
  const daysLeft = remainingDays(usage?.expires_at ?? null);
  const canSubmitNew =
    canManage &&
    status !== 'suspended' &&
    (mode === 'settings' ? showCheckout || status === 'expired' : !latestPayment || latestPayment.status === 'rejected' || showCheckout);

  return (
    <div className="space-y-6">
      {mode === 'onboarding' && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">
              ChatMate CRM by Vertexia
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Workspace Subscription & Verification
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadData(true)}
              disabled={refreshing}
            >
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh Status
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await signOut();
                router.push('/login');
              }}
            >
              <LogOut className="mr-1.5 h-3.5 w-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      )}

      {/* Status Banner */}
      <Card className="border-border bg-card">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-lg">
                {usage?.plan_name ? `${usage.plan_name} Plan` : 'No Active Plan'}
              </CardTitle>
              <Badge
                variant={
                  status === 'active'
                    ? 'default'
                    : status === 'suspended'
                      ? 'destructive'
                      : 'secondary'
                }
              >
                {status.replace('_', ' ')}
              </Badge>
            </div>
            <CardDescription>
              {status === 'active' && daysLeft !== null
                ? `Active through ${formatDate(usage?.expires_at ?? null)} (${daysLeft} days remaining).`
                : status === 'expired'
                  ? 'Your subscription has expired. Existing data is preserved read-only; renew to resume messaging.'
                  : status === 'suspended'
                    ? usage?.suspension_reason || 'This workspace has been suspended by Vertexia.'
                    : 'Select a plan and submit manual payment details to activate your workspace.'}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {status === 'active' && mode === 'onboarding' && (
              <Link href="/dashboard">
                <Button>Enter Dashboard</Button>
              </Link>
            )}
            {mode === 'settings' && canManage && status !== 'suspended' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCheckout((v) => !v)}
              >
                <CreditCard className="mr-1.5 h-4 w-4" />
                {showCheckout ? 'Hide Renewal / Upgrade' : 'Renew or Upgrade Plan'}
              </Button>
            )}
          </div>
        </CardHeader>

        {usage && (
          <CardContent className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <UsageBar
              label="Team members"
              usedText={`${usage.team_members.used} / ${usage.team_members.allowed}`}
              pct={(usage.team_members.used / Math.max(1, usage.team_members.allowed)) * 100}
            />
            <UsageBar
              label="Saved contacts"
              usedText={`${usage.contacts.used.toLocaleString()} / ${usage.contacts.allowed.toLocaleString()}`}
              pct={(usage.contacts.used / Math.max(1, usage.contacts.allowed)) * 100}
            />
            <UsageBar
              label="Monthly broadcast recipient slots"
              usedText={`${usage.broadcast_recipients.used.toLocaleString()} / ${usage.broadcast_recipients.allowed.toLocaleString()}`}
              pct={
                (usage.broadcast_recipients.used /
                  Math.max(1, usage.broadcast_recipients.allowed)) *
                100
              }
            />
            <UsageBar
              label="Media storage"
              usedText={`${formatBytes(usage.media_storage.used_bytes)} / ${formatBytes(usage.media_storage.allowed_bytes)}`}
              pct={
                (usage.media_storage.used_bytes /
                  Math.max(1, usage.media_storage.allowed_bytes)) *
                100
              }
            />
          </CardContent>
        )}
      </Card>

      {/* Non-admin staff notice */}
      {!canManage && (
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-muted-foreground" />
              Workspace Owner / Admin Required
            </CardTitle>
            <CardDescription>
              Only your workspace owner or administrator can select plans, upload payment proofs, or renew the subscription. Please contact your business owner.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {/* Latest Payment Verification Status */}
      {canManage && latestPayment && (
        <Card className="border-border bg-card">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                {latestPayment.status === 'approved' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : latestPayment.status === 'rejected' ? (
                  <AlertCircle className="h-4 w-4 text-destructive" />
                ) : (
                  <Clock className="h-4 w-4 text-amber-500" />
                )}
                Latest Payment Verification
              </CardTitle>
              <Badge
                variant={
                  latestPayment.status === 'approved'
                    ? 'default'
                    : latestPayment.status === 'rejected'
                      ? 'destructive'
                      : 'secondary'
                }
              >
                {latestPayment.status === 'pending'
                  ? 'Payment under review'
                  : latestPayment.status === 'approved'
                    ? 'Payment approved'
                    : 'Payment rejected'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Package</p>
              <p className="font-medium capitalize">{latestPayment.plan_id}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Amount</p>
              <p className="font-medium">{formatPkr(latestPayment.amount_pkr)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Transaction Reference</p>
              <p className="font-mono text-xs">{latestPayment.payment_reference}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Submitted</p>
              <p className="font-medium">{formatDate(latestPayment.submitted_at)}</p>
            </div>
            {latestPayment.status === 'rejected' && latestPayment.rejection_reason && (
              <div className="sm:col-span-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                Rejection reason: {latestPayment.rejection_reason}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Plan Selection & Manual Checkout */}
      {canSubmitNew && (
        <div className="space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              Choose a ChatMate CRM Plan
            </h2>
            <p className="text-xs text-muted-foreground">
              Applicable Meta WhatsApp messaging fees and optional BYOK AI usage charges are billed separately by Meta / your AI provider.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {plans.map((plan) => {
              const isSelected = plan.id === selectedPlan?.id;
              return (
                <Card
                  key={plan.id}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'border-primary ring-1 ring-primary' : 'border-border'
                  }`}
                  onClick={() => setSelectedPlanId(plan.id)}
                >
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg">{plan.name}</CardTitle>
                      {isSelected && <Badge>Selected</Badge>}
                    </div>
                    <div className="mt-1 text-2xl font-bold text-foreground">
                      {formatPkr(plan.monthly_price_pkr)}
                      <span className="text-xs font-normal text-muted-foreground">
                        {' '}
                        / {plan.duration_days} days
                      </span>
                    </div>
                    <CardDescription>{plan.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                    <div>• {plan.max_whatsapp_numbers} WhatsApp Business number</div>
                    <div>• Up to {plan.max_team_members} team members</div>
                    <div>• Up to {plan.max_contacts.toLocaleString()} saved contacts</div>
                    <div>
                      • {plan.max_monthly_broadcast_recipients.toLocaleString()} monthly broadcast recipient slots
                    </div>
                    <div>• {formatBytes(plan.media_allowance_bytes)} media storage allowance</div>
                    <div>• Shared inbox, Sales pipelines, Basic automations & Developer API</div>
                    <div>
                      • Advanced visual flows:{' '}
                      {plan.feature_advanced_flows ? 'Included' : 'Not included'}
                    </div>
                    <div>
                      • AI assistant (BYOK):{' '}
                      {plan.feature_ai_assistant ? 'Included' : 'Not included'}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {selectedPlan && (
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-base">Order Summary & Manual Payment</CardTitle>
                <CardDescription>
                  Submit your transfer details below. Subscriptions are activated after Vertexia verifies your payment.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmitPayment} className="space-y-5">
                  {formError && (
                    <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                      {formError}
                    </div>
                  )}
                  {formSuccess && (
                    <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400">
                      {formSuccess}
                    </div>
                  )}

                  <label className="flex items-center justify-between rounded-md border border-border p-3 text-sm">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={includeSetup}
                        onChange={(e) => setIncludeSetup(e.target.checked)}
                        className="h-4 w-4 accent-primary"
                      />
                      <span>Optional one-time assisted setup service</span>
                    </span>
                    <span className="font-medium">
                      +{formatPkr(selectedPlan.assisted_setup_fee_pkr)}
                    </span>
                  </label>

                  <div className="space-y-1.5 rounded-md bg-muted/60 p-4 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {selectedPlan.name} ({selectedPlan.duration_days} days)
                      </span>
                      <span>{formatPkr(selectedPlan.monthly_price_pkr)}</span>
                    </div>
                    {includeSetup && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Assisted setup (one-time)</span>
                        <span>{formatPkr(setupFee)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-border pt-2 font-semibold">
                      <span>Total payable</span>
                      <span>{formatPkr(totalPkr)}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Payment Method</Label>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {methods.map((m) => (
                        <button
                          key={m.method}
                          type="button"
                          onClick={() => setSelectedMethod(m.method)}
                          className={`rounded-md border p-3 text-left text-xs transition-colors ${
                            selectedMethod === m.method
                              ? 'border-primary bg-primary/5'
                              : 'border-border hover:bg-muted/50'
                          }`}
                        >
                          <div className="font-semibold text-foreground">{m.label}</div>
                          <div className="mt-0.5 text-muted-foreground">
                            {m.is_enabled && m.account_number ? 'Available' : 'Unavailable (not configured)'}
                          </div>
                        </button>
                      ))}
                    </div>
                    {activeMethodConfig && (
                      <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
                        {activeMethodConfig.is_enabled && activeMethodConfig.account_number ? (
                          <div className="space-y-1">
                            {activeMethodConfig.bank_name && (
                              <div>Bank: {activeMethodConfig.bank_name}</div>
                            )}
                            <div>Title: {activeMethodConfig.account_title}</div>
                            <div>Account / Wallet: {activeMethodConfig.account_number}</div>
                            {activeMethodConfig.iban && <div>IBAN: {activeMethodConfig.iban}</div>}
                            {activeMethodConfig.instructions && (
                              <div className="text-muted-foreground">
                                {activeMethodConfig.instructions}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-muted-foreground">
                            Receiving account details for {activeMethodConfig.label} have not been configured yet.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="paymentRef">Transaction Reference / TID</Label>
                      <Input
                        id="paymentRef"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="e.g. JC-98234123"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="paymentProof">Payment Proof (JPEG/PNG/WebP/PDF, max 5 MB)</Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="paymentProof"
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf"
                          onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                        />
                        <Upload className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </div>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={
                      submitting ||
                      !activeMethodConfig?.is_enabled ||
                      !activeMethodConfig?.account_number
                    }
                    className="w-full sm:w-auto"
                  >
                    {submitting ? 'Submitting payment...' : `Submit ${formatPkr(totalPkr)} Payment`}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Payment & Subscription History */}
      {canManage && (payments.length > 0 || history.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Payment History</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {payments.length === 0 ? (
                <p className="text-muted-foreground">No payments submitted yet.</p>
              ) : (
                payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-md border border-border p-2.5"
                  >
                    <div>
                      <div className="font-medium capitalize">
                        {p.plan_id} · {formatPkr(p.amount_pkr)}
                      </div>
                      <div className="text-muted-foreground">
                        {p.payment_reference} · {formatDate(p.submitted_at)}
                      </div>
                    </div>
                    <Badge variant={p.status === 'approved' ? 'default' : p.status === 'rejected' ? 'destructive' : 'secondary'}>
                      {p.status}
                    </Badge>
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
                <p className="text-muted-foreground">No subscription events recorded yet.</p>
              ) : (
                history.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-md border border-border p-2.5"
                  >
                    <div>
                      <div className="font-medium">{h.event_type.replace(/_/g, ' ')}</div>
                      <div className="text-muted-foreground">
                        {h.plan_id ?? '—'} · {formatDate(h.recorded_at)}
                      </div>
                    </div>
                    <Badge variant="secondary">{h.status}</Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
