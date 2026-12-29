import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> }
) {
  try {
    const { userSupabase } = await requirePlatformAdmin();
    const { accountId } = await params;

    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      reason?: unknown;
      plan_id?: unknown;
      duration_days?: unknown;
    } | null;

    const action = body?.action;
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';

    if (action === 'suspend') {
      if (reason.length < 3) {
        return NextResponse.json(
          { error: 'A suspension reason (at least 3 characters) is required.' },
          { status: 400 }
        );
      }
      const { data, error } = await userSupabase.rpc('admin_suspend_subscription', {
        p_account_id: accountId,
        p_reason: reason,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ ok: true, subscription: data });
    }

    if (action === 'reactivate') {
      const { data, error } = await userSupabase.rpc('admin_reactivate_subscription', {
        p_account_id: accountId,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ ok: true, subscription: data });
    }

    if (action === 'assign_plan') {
      const planId = typeof body?.plan_id === 'string' ? body.plan_id.trim() : '';
      const durationDays =
        typeof body?.duration_days === 'number' && Number.isInteger(body.duration_days)
          ? body.duration_days
          : null;

      if (!planId) {
        return NextResponse.json({ error: 'plan_id is required.' }, { status: 400 });
      }
      if (durationDays !== null && durationDays > 0 && reason.length < 3) {
        return NextResponse.json(
          { error: 'A documented reason is required for manual extensions or complimentary activations.' },
          { status: 400 }
        );
      }

      const { data, error } = await userSupabase.rpc('admin_assign_plan', {
        p_account_id: accountId,
        p_plan_id: planId,
        p_duration_days: durationDays,
        p_reason: reason || null,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ ok: true, subscription: data });
    }

    return NextResponse.json({ error: 'Invalid subscription action.' }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
