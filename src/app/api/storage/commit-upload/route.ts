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

    const admin = supabaseAdmin();
    const { data, error } = await admin.rpc('commit_media_upload', {
      p_reservation_id: reservationId,
      p_account_id: ctx.accountId,
    });

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Could not commit upload' },
        { status: 400 }
      );
    }

    if (!data.ok) {
      if (data.reason === 'size_exceeded' && data.bucket_id && data.object_path) {
        await admin.storage.from(data.bucket_id).remove([data.object_path]);
        return NextResponse.json(
          { error: 'Uploaded file exceeded reserved quota', code: 'QUOTA_EXCEEDED' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: `Upload verification failed (${data.reason ?? 'unknown'})` },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, actualBytes: data.actual_bytes });
  } catch (err) {
    return toErrorResponse(err);
  }
}
