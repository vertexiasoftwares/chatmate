import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';
import { computeEffectiveStatus, type SubscriptionStatus } from '@/lib/subscriptions/guard';

export async function GET() {
  try {
    const { adminDb } = await requirePlatformAdmin();

    const [subsRes, accountsRes, plansRes, historyRes] = await Promise.all([
      adminDb
        .from('account_subscriptions')
        .select(
          'account_id, plan_id, status, starts_at, expires_at, activated_at, suspended_at, suspension_reason, price_snapshot_pkr, updated_at'
        )
        .order('updated_at', { ascending: false }),
      adminDb.from('accounts').select('id, name, business_phone'),
      adminDb.from('subscription_plans').select('id, name').order('sort_order'),
      adminDb
        .from('account_subscription_history')
        .select('id, account_id, plan_id, status, starts_at, expires_at, price_snapshot_pkr, event_type, recorded_at')
        .order('recorded_at', { ascending: false })
        .limit(50),
    ]);

    const acctMap = new Map((accountsRes.data ?? []).map((a) => [a.id, a]));

    const subscriptions = (subsRes.data ?? []).map((s) => {
      const acct = acctMap.get(s.account_id);
      return {
        ...s,
        effective_status: computeEffectiveStatus(s.status as SubscriptionStatus, s.expires_at),
        business_name: acct?.name ?? 'Unknown',
        business_phone: acct?.business_phone ?? null,
      };
    });

    const history = (historyRes.data ?? []).map((h) => ({
      ...h,
      business_name: acctMap.get(h.account_id)?.name ?? 'Unknown',
    }));

    return NextResponse.json({
      subscriptions,
      plans: plansRes.data ?? [],
      history,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
