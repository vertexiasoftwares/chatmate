import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userSupabase } = await requirePlatformAdmin();
    const { id } = await params;

    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      confirmed_verified?: unknown;
      reason?: unknown;
    } | null;

    const action = body?.action;
    if (action === 'approve') {
      if (body?.confirmed_verified !== true) {
        return NextResponse.json(
          {
            error:
              'Explicit confirmation that payment was verified against bank/wallet records is required.',
          },
          { status: 400 }
        );
      }

      const { data, error } = await userSupabase.rpc('admin_approve_payment', {
        p_payment_id: id,
      });

      if (error) {
        if (error.code === '23505') {
          return NextResponse.json(
            { error: error.message || 'Payment has already been processed.' },
            { status: 409 }
          );
        }
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true, subscription: data });
    }

    if (action === 'reject') {
      const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
      if (reason.length < 3) {
        return NextResponse.json(
          { error: 'Please provide a rejection reason (at least 3 characters).' },
          { status: 400 }
        );
      }

      const { data, error } = await userSupabase.rpc('admin_reject_payment', {
        p_payment_id: id,
        p_reason: reason,
      });

      if (error) {
        if (error.code === '23505') {
          return NextResponse.json(
            { error: error.message || 'Payment has already been processed.' },
            { status: 409 }
          );
        }
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true, payment: data });
    }

    return NextResponse.json({ error: 'Invalid review action.' }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
