import { NextResponse } from 'next/server';
import { requireSubscribedRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export async function POST(request: Request) {
  try {
    const ctx = await requireSubscribedRole('agent');
    const body = (await request.json().catch(() => null)) as {
      reservationId?: unknown;
    } | null;

    const reservationId =
      typeof body?.reservationId === 'string' ? body.reservationId.trim() : '';
    if (!reservationId) {
      return NextResponse.json({ error: 'reservationId is required' }, { status: 400 });
    }

    await supabaseAdmin().rpc('release_media_upload', {
      p_reservation_id: reservationId,
      p_account_id: ctx.accountId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
