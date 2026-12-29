import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';
import { computeEffectiveStatus, type SubscriptionStatus } from '@/lib/subscriptions/guard';

export async function GET() {
  try {
    const { adminDb } = await requirePlatformAdmin();

    const [accountsRes, subsRes, paymentsRes, auditRes] = await Promise.all([
      adminDb
        .from('accounts')
        .select('id, name, business_phone, owner_user_id, created_at')
        .order('created_at', { ascending: false }),
      adminDb
        .from('account_subscriptions')
        .select('account_id, plan_id, status, expires_at'),
      adminDb
        .from('payment_submissions')
        .select('id, account_id, plan_id, plan_price_snapshot_pkr, assisted_setup_fee_pkr, amount_pkr, status, reviewed_at, submitted_at'),
      adminDb
        .from('admin_audit_logs')
        .select('id, admin_user_id, account_id, action, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    const accounts = accountsRes.data ?? [];
    const subs = subsRes.data ?? [];
    const payments = paymentsRes.data ?? [];
    const recentAudit = auditRes.data ?? [];

    const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));

    let activeCount = 0;
    let pendingCount = 0;
    let expiredCount = 0;
    let suspendedCount = 0;
    let starterActive = 0;
    let businessActive = 0;

    for (const s of subs) {
      const eff = computeEffectiveStatus(s.status as SubscriptionStatus, s.expires_at);
      if (eff === 'active') {
        activeCount++;
        if (s.plan_id === 'starter') starterActive++;
        if (s.plan_id === 'business') businessActive++;
      } else if (eff === 'pending_payment') {
        pendingCount++;
      } else if (eff === 'expired') {
        expiredCount++;
      } else if (eff === 'suspended') {
        suspendedCount++;
      }
    }

    // Current Asia/Karachi month prefix (YYYY-MM)
    const karachiMonth = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
    });

    let pendingPayments = 0;
    let approvedPayments = 0;
    let monthlySubscriptionRevenuePkr = 0;
    let monthlySetupRevenuePkr = 0;

    for (const p of payments) {
      if (p.status === 'pending') pendingPayments++;
      if (p.status === 'approved') {
        approvedPayments++;
        const revDate = p.reviewed_at || p.submitted_at;
        if (revDate) {
          const pMonth = new Date(revDate).toLocaleDateString('en-CA', {
            timeZone: 'Asia/Karachi',
            year: 'numeric',
            month: '2-digit',
          });
          if (pMonth === karachiMonth) {
            monthlySubscriptionRevenuePkr += p.plan_price_snapshot_pkr ?? 0;
            monthlySetupRevenuePkr += p.assisted_setup_fee_pkr ?? 0;
          }
        }
      }
    }

    return NextResponse.json({
      metrics: {
        total_businesses: accounts.length,
        active_subscriptions: activeCount,
        pending_subscriptions: pendingCount,
        expired_subscriptions: expiredCount,
        suspended_businesses: suspendedCount,
        pending_payments: pendingPayments,
        approved_payments: approvedPayments,
        monthly_subscription_revenue_pkr: monthlySubscriptionRevenuePkr,
        monthly_setup_revenue_pkr: monthlySetupRevenuePkr,
        monthly_total_revenue_pkr: monthlySubscriptionRevenuePkr + monthlySetupRevenuePkr,
        starter_active: starterActive,
        business_active: businessActive,
      },
      recent_registrations: accounts.slice(0, 8).map((a) => ({
        id: a.id,
        name: a.name,
        business_phone: a.business_phone,
        created_at: a.created_at,
      })),
      recent_audit_logs: recentAudit.map((l) => ({
        ...l,
        account_name: l.account_id ? accountNameById.get(l.account_id) ?? null : null,
      })),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
