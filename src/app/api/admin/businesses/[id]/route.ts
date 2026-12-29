import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';
import { getAccountUsageSummary } from '@/lib/subscriptions/guard';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { adminDb } = await requirePlatformAdmin();
    const { id } = await params;

    const [acctRes, ownerRes, waRes, paymentsRes, historyRes] = await Promise.all([
      adminDb
        .from('accounts')
        .select('id, name, business_phone, owner_user_id, created_at')
        .eq('id', id)
        .maybeSingle(),
      adminDb
        .from('profiles')
        .select('full_name, email')
        .eq('account_id', id)
        .eq('account_role', 'owner')
        .maybeSingle(),
      adminDb
        .from('whatsapp_config')
        .select('status, registered_at, connected_at')
        .eq('account_id', id)
        .maybeSingle(),
      adminDb
        .from('payment_submissions')
        .select(
          'id, plan_id, plan_price_snapshot_pkr, assisted_setup_fee_pkr, amount_pkr, currency, payment_method, payment_reference, status, reviewed_at, rejection_reason, submitted_at'
        )
        .eq('account_id', id)
        .order('submitted_at', { ascending: false })
        .limit(50),
      adminDb
        .from('account_subscription_history')
        .select(
          'id, plan_id, status, starts_at, expires_at, activated_at, price_snapshot_pkr, event_type, recorded_at'
        )
        .eq('account_id', id)
        .order('recorded_at', { ascending: false })
        .limit(50),
    ]);

    if (!acctRes.data) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 });
    }

    const usage = await getAccountUsageSummary(id, adminDb);

    return NextResponse.json({
      business: {
        ...acctRes.data,
        owner_name: ownerRes.data?.full_name ?? null,
        owner_email: ownerRes.data?.email ?? null,
        whatsapp_status: waRes.data?.status ?? 'not_configured',
        whatsapp_registered_at: waRes.data?.registered_at ?? null,
        whatsapp_connected_at: waRes.data?.connected_at ?? null,
      },
      usage,
      payments: paymentsRes.data ?? [],
      history: historyRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
