import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export type SubscriptionStatus =
  | 'pending_payment'
  | 'active'
  | 'expired'
  | 'suspended';

export type FeatureKey =
  | 'feature_shared_inbox'
  | 'feature_sales_pipelines'
  | 'feature_basic_automations'
  | 'feature_advanced_flows'
  | 'feature_ai_assistant'
  | 'feature_developer_api';

export type SubscriptionErrorCode =
  | 'SUBSCRIPTION_PENDING'
  | 'SUBSCRIPTION_EXPIRED'
  | 'SUBSCRIPTION_SUSPENDED'
  | 'FEATURE_NOT_INCLUDED'
  | 'QUOTA_EXCEEDED';

export interface SubscriptionEntitlements {
  plan_id?: string;
  name?: string;
  monthly_price_pkr?: number;
  duration_days?: number;
  assisted_setup_fee_pkr?: number;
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

export interface AccountSubscriptionState {
  accountId: string;
  planId: string | null;
  planName: string | null;
  rawStatus: SubscriptionStatus;
  effectiveStatus: SubscriptionStatus;
  startsAt: string | null;
  expiresAt: string | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  entitlements: SubscriptionEntitlements;
}

const DEFAULT_ENTITLEMENTS: SubscriptionEntitlements = {
  max_whatsapp_numbers: 1,
  max_team_members: 2,
  max_contacts: 2500,
  max_monthly_broadcast_recipients: 5000,
  media_allowance_bytes: 1073741824,
  feature_shared_inbox: true,
  feature_sales_pipelines: true,
  feature_basic_automations: true,
  feature_advanced_flows: false,
  feature_ai_assistant: false,
  feature_developer_api: true,
};

export class SubscriptionError extends Error {
  readonly status: number;
  readonly code: SubscriptionErrorCode;
  readonly subscriptionStatus: SubscriptionStatus;
  readonly planId: string | null;
  readonly feature?: FeatureKey;

  constructor(opts: {
    message: string;
    status: number;
    code: SubscriptionErrorCode;
    subscriptionStatus: SubscriptionStatus;
    planId: string | null;
    feature?: FeatureKey;
  }) {
    super(opts.message);
    this.name = 'SubscriptionError';
    this.status = opts.status;
    this.code = opts.code;
    this.subscriptionStatus = opts.subscriptionStatus;
    this.planId = opts.planId;
    this.feature = opts.feature;
  }
}

export function computeEffectiveStatus(
  status: SubscriptionStatus,
  expiresAt: string | null
): SubscriptionStatus {
  if (status === 'active' && expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (!Number.isNaN(expMs) && expMs <= Date.now()) {
      return 'expired';
    }
  }
  return status;
}

export async function getAccountSubscriptionState(
  accountId: string,
  db: SupabaseClient = supabaseAdmin()
): Promise<AccountSubscriptionState> {
  const { data: sub, error } = await db
    .from('account_subscriptions')
    .select(
      'account_id, plan_id, status, starts_at, expires_at, activated_at, suspended_at, suspension_reason, entitlements_snapshot'
    )
    .eq('account_id', accountId)
    .maybeSingle();

  if (error || !sub) {
    return {
      accountId,
      planId: null,
      planName: null,
      rawStatus: 'pending_payment',
      effectiveStatus: 'pending_payment',
      startsAt: null,
      expiresAt: null,
      activatedAt: null,
      suspendedAt: null,
      suspensionReason: null,
      entitlements: { ...DEFAULT_ENTITLEMENTS },
    };
  }

  let snapshot = (sub.entitlements_snapshot ?? null) as Partial<SubscriptionEntitlements> | null;
  let planName: string | null = snapshot?.name ?? null;

  if (!snapshot && sub.plan_id) {
    const { data: plan } = await db
      .from('subscription_plans')
      .select('*')
      .eq('id', sub.plan_id)
      .maybeSingle();
    if (plan) {
      snapshot = plan as unknown as Partial<SubscriptionEntitlements>;
      planName = plan.name;
    }
  }

  const rawStatus = sub.status as SubscriptionStatus;
  const effectiveStatus = computeEffectiveStatus(rawStatus, sub.expires_at);

  return {
    accountId,
    planId: sub.plan_id,
    planName,
    rawStatus,
    effectiveStatus,
    startsAt: sub.starts_at,
    expiresAt: sub.expires_at,
    activatedAt: sub.activated_at,
    suspendedAt: sub.suspended_at,
    suspensionReason: sub.suspension_reason,
    entitlements: {
      ...DEFAULT_ENTITLEMENTS,
      ...(snapshot ?? {}),
    },
  };
}

export async function requireActiveSubscription(
  accountId: string,
  requiredFeature?: FeatureKey,
  db: SupabaseClient = supabaseAdmin()
): Promise<AccountSubscriptionState> {
  const state = await getAccountSubscriptionState(accountId, db);

  if (state.effectiveStatus === 'pending_payment') {
    throw new SubscriptionError({
      message: 'Workspace subscription payment is pending verification.',
      status: 402,
      code: 'SUBSCRIPTION_PENDING',
      subscriptionStatus: state.effectiveStatus,
      planId: state.planId,
    });
  }

  if (state.effectiveStatus === 'expired') {
    throw new SubscriptionError({
      message: 'Workspace subscription has expired. Please renew to continue.',
      status: 402,
      code: 'SUBSCRIPTION_EXPIRED',
      subscriptionStatus: state.effectiveStatus,
      planId: state.planId,
    });
  }

  if (state.effectiveStatus === 'suspended') {
    throw new SubscriptionError({
      message: 'Workspace subscription is suspended.',
      status: 403,
      code: 'SUBSCRIPTION_SUSPENDED',
      subscriptionStatus: state.effectiveStatus,
      planId: state.planId,
    });
  }

  if (requiredFeature && !state.entitlements[requiredFeature]) {
    throw new SubscriptionError({
      message: `Your current plan does not include '${requiredFeature}'.`,
      status: 403,
      code: 'FEATURE_NOT_INCLUDED',
      subscriptionStatus: state.effectiveStatus,
      planId: state.planId,
      feature: requiredFeature,
    });
  }

  return state;
}

export async function isWorkspaceSubscriptionActive(
  accountId: string,
  db: SupabaseClient = supabaseAdmin()
): Promise<boolean> {
  const state = await getAccountSubscriptionState(accountId, db);
  return state.effectiveStatus === 'active';
}

export async function hasWorkspaceFeature(
  accountId: string,
  feature: FeatureKey,
  db: SupabaseClient = supabaseAdmin()
): Promise<boolean> {
  const state = await getAccountSubscriptionState(accountId, db);
  return state.effectiveStatus === 'active' && Boolean(state.entitlements[feature]);
}

export interface AccountUsageSummary {
  status: SubscriptionStatus;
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

export async function getAccountUsageSummary(
  accountId: string,
  db: SupabaseClient = supabaseAdmin()
): Promise<AccountUsageSummary> {
  const state = await getAccountSubscriptionState(accountId, db);

  const [membersRes, contactsRes, windowRes, mediaRes] = await Promise.all([
    db.from('profiles').select('*', { count: 'exact', head: true }).eq('account_id', accountId),
    db.from('contacts').select('*', { count: 'exact', head: true }).eq('account_id', accountId),
    db.rpc('current_billing_window', { p_account_id: accountId }),
    db.rpc('get_account_media_usage_bytes', { p_account_id: accountId }),
  ]);

  const win = Array.isArray(windowRes.data) ? windowRes.data[0] : windowRes.data;
  const periodStart: string | null = win?.period_start ?? null;
  const periodEnd: string | null = win?.period_end ?? null;

  let broadcastUsed = 0;
  if (periodStart) {
    const { data: resRows } = await db
      .from('broadcast_quota_reservations')
      .select('reserved_slots')
      .eq('account_id', accountId)
      .eq('period_start', periodStart)
      .eq('status', 'reserved');
    if (resRows) {
      broadcastUsed = resRows.reduce((acc, r) => acc + (r.reserved_slots ?? 0), 0);
    }
  }

  return {
    status: state.effectiveStatus,
    plan_id: state.planId,
    plan_name: state.planName,
    starts_at: state.startsAt,
    expires_at: state.expiresAt,
    suspended_at: state.suspendedAt,
    suspension_reason: state.suspensionReason,
    team_members: {
      used: membersRes.count ?? 0,
      allowed: state.entitlements.max_team_members,
    },
    contacts: {
      used: contactsRes.count ?? 0,
      allowed: state.entitlements.max_contacts,
    },
    broadcast_recipients: {
      used: broadcastUsed,
      allowed: state.entitlements.max_monthly_broadcast_recipients,
      period_start: periodStart,
      period_end: periodEnd,
    },
    media_storage: {
      used_bytes: typeof mediaRes.data === 'number' ? mediaRes.data : Number(mediaRes.data ?? 0),
      allowed_bytes: state.entitlements.media_allowance_bytes,
    },
    features: {
      shared_inbox: state.entitlements.feature_shared_inbox,
      sales_pipelines: state.entitlements.feature_sales_pipelines,
      basic_automations: state.entitlements.feature_basic_automations,
      advanced_flows: state.entitlements.feature_advanced_flows,
      ai_assistant: state.entitlements.feature_ai_assistant,
      developer_api: state.entitlements.feature_developer_api,
    },
  };
}
