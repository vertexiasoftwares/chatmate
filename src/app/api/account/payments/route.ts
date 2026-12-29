import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getAccountSubscriptionState } from '@/lib/subscriptions/guard';

const ALLOWED_METHODS = ['bank_transfer', 'jazzcash', 'easypaisa'] as const;

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const db = supabaseAdmin();
    const canManage = ctx.role === 'owner' || ctx.role === 'admin';

    if (!canManage) {
      return NextResponse.json({
        can_manage: false,
        payments: [],
        history: [],
      });
    }

    const [paymentsRes, historyRes] = await Promise.all([
      db
        .from('payment_submissions')
        .select(
          'id, plan_id, plan_price_snapshot_pkr, assisted_setup_fee_pkr, amount_pkr, currency, payment_method, payment_reference, proof_storage_path, status, reviewed_at, rejection_reason, submitted_at'
        )
        .eq('account_id', ctx.accountId)
        .order('submitted_at', { ascending: false })
        .limit(50),
      db
        .from('account_subscription_history')
        .select(
          'id, plan_id, status, starts_at, expires_at, activated_at, price_snapshot_pkr, event_type, recorded_at'
        )
        .eq('account_id', ctx.accountId)
        .order('recorded_at', { ascending: false })
        .limit(50),
    ]);

    if (paymentsRes.error) {
      return NextResponse.json({ error: paymentsRes.error.message }, { status: 500 });
    }
    if (historyRes.error) {
      return NextResponse.json({ error: historyRes.error.message }, { status: 500 });
    }

    return NextResponse.json({
      can_manage: true,
      payments: paymentsRes.data ?? [],
      history: historyRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const db = supabaseAdmin();

    const subState = await getAccountSubscriptionState(ctx.accountId, db);
    if (subState.effectiveStatus === 'suspended') {
      return NextResponse.json(
        {
          error:
            'Suspended workspaces cannot self-reactivate through payment submission. Contact Vertexia support.',
          code: 'SUBSCRIPTION_SUSPENDED',
        },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      plan_id?: unknown;
      payment_method?: unknown;
      payment_reference?: unknown;
      include_assisted_setup?: unknown;
      proof_storage_path?: unknown;
    } | null;

    const planId = typeof body?.plan_id === 'string' ? body.plan_id.trim() : '';
    const paymentMethod = typeof body?.payment_method === 'string' ? body.payment_method.trim() : '';
    const paymentReference =
      typeof body?.payment_reference === 'string' ? body.payment_reference.trim() : '';
    const includeSetup = Boolean(body?.include_assisted_setup);
    const proofPath =
      typeof body?.proof_storage_path === 'string' ? body.proof_storage_path.trim() : '';

    if (!planId) {
      return NextResponse.json({ error: 'Please select a subscription plan.' }, { status: 400 });
    }
    if (!ALLOWED_METHODS.includes(paymentMethod as (typeof ALLOWED_METHODS)[number])) {
      return NextResponse.json({ error: 'Invalid payment method.' }, { status: 400 });
    }
    if (paymentReference.length < 3 || paymentReference.length > 120) {
      return NextResponse.json(
        { error: 'Transaction reference must be between 3 and 120 characters.' },
        { status: 400 }
      );
    }

    // Verify receiving method is configured & enabled
    const { data: methodRow, error: methodErr } = await db
      .from('payment_receiving_accounts')
      .select('method, is_enabled, account_number')
      .eq('method', paymentMethod)
      .maybeSingle();

    if (methodErr || !methodRow || !methodRow.is_enabled || !methodRow.account_number) {
      return NextResponse.json(
        { error: 'Selected payment method is currently unavailable.' },
        { status: 400 }
      );
    }

    // Verify plan & compute server-authoritative totals
    const { data: plan, error: planErr } = await db
      .from('subscription_plans')
      .select('id, monthly_price_pkr, assisted_setup_fee_pkr, is_available')
      .eq('id', planId)
      .eq('is_available', true)
      .maybeSingle();

    if (planErr || !plan) {
      return NextResponse.json({ error: 'Selected plan is not available.' }, { status: 400 });
    }

    // Validate proof ownership and existence in private bucket
    if (proofPath) {
      const expectedPrefix = `account-${ctx.accountId}/`;
      if (!proofPath.startsWith(expectedPrefix) || proofPath.includes('..')) {
        return NextResponse.json(
          { error: 'Invalid payment proof path for this workspace.' },
          { status: 403 }
        );
      }
      const { data: signed, error: signErr } = await db.storage
        .from('payment-proofs')
        .createSignedUrl(proofPath, 60);
      if (signErr || !signed?.signedUrl) {
        return NextResponse.json(
          { error: 'Uploaded payment proof could not be verified in storage.' },
          { status: 400 }
        );
      }
    }

    const setupFee = includeSetup ? plan.assisted_setup_fee_pkr : 0;
    const totalAmount = plan.monthly_price_pkr + setupFee;

    const { data: inserted, error: insertErr } = await db
      .from('payment_submissions')
      .insert({
        account_id: ctx.accountId,
        submitted_by_user_id: ctx.userId,
        plan_id: plan.id,
        plan_price_snapshot_pkr: plan.monthly_price_pkr,
        assisted_setup_fee_pkr: setupFee,
        amount_pkr: totalAmount,
        currency: 'PKR',
        payment_method: paymentMethod,
        payment_reference: paymentReference,
        proof_storage_path: proofPath || null,
        status: 'pending',
      })
      .select(
        'id, plan_id, plan_price_snapshot_pkr, assisted_setup_fee_pkr, amount_pkr, currency, payment_method, payment_reference, proof_storage_path, status, submitted_at'
      )
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return NextResponse.json(
          { error: 'A payment with this transaction reference has already been submitted.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: insertErr.message }, { status: 400 });
    }

    return NextResponse.json({ payment: inserted }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
