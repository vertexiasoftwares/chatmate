import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';
import { computeEffectiveStatus, type SubscriptionStatus } from '@/lib/subscriptions/guard';

export async function GET(request: Request) {
  try {
    const { adminDb } = await requirePlatformAdmin();
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const statusFilter = url.searchParams.get('status') ?? 'all';
    const planFilter = url.searchParams.get('plan_id') ?? 'all';

    const [accountsRes, profilesRes, subsRes, waRes] = await Promise.all([
      adminDb
        .from('accounts')
        .select('id, name, business_phone, owner_user_id, created_at')
        .order('created_at', { ascending: false }),
      adminDb
        .from('profiles')
        .select('user_id, account_id, full_name, email, account_role')
        .eq('account_role', 'owner'),
      adminDb
        .from('account_subscriptions')
        .select('account_id, plan_id, status, expires_at, activated_at'),
      adminDb
        .from('whatsapp_config')
        .select('account_id, status, registered_at'),
    ]);

    const ownerByAccount = new Map(
      (profilesRes.data ?? []).map((p) => [p.account_id, p])
    );
    const subByAccount = new Map(
      (subsRes.data ?? []).map((s) => [s.account_id, s])
    );
    const waByAccount = new Map(
      (waRes.data ?? []).map((w) => [w.account_id, w])
    );

    const rows = (accountsRes.data ?? [])
      .map((a) => {
        const owner = ownerByAccount.get(a.id);
        const sub = subByAccount.get(a.id);
        const wa = waByAccount.get(a.id);
        const effectiveStatus = sub
          ? computeEffectiveStatus(sub.status as SubscriptionStatus, sub.expires_at)
          : 'pending_payment';

        return {
          id: a.id,
          name: a.name,
          business_phone: a.business_phone,
          created_at: a.created_at,
          owner_name: owner?.full_name ?? null,
          owner_email: owner?.email ?? null,
          plan_id: sub?.plan_id ?? null,
          subscription_status: effectiveStatus,
          expires_at: sub?.expires_at ?? null,
          activated_at: sub?.activated_at ?? null,
          whatsapp_status: wa?.status ?? 'not_configured',
          whatsapp_registered_at: wa?.registered_at ?? null,
        };
      })
      .filter((r) => {
        if (statusFilter !== 'all' && r.subscription_status !== statusFilter) return false;
        if (planFilter !== 'all' && r.plan_id !== planFilter) return false;
        if (q) {
          const hay = [r.name, r.owner_name, r.owner_email, r.business_phone]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    return NextResponse.json({ businesses: rows });
  } catch (err) {
    return toErrorResponse(err);
  }
}
