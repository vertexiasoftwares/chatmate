import { NextResponse } from 'next/server';
import { requireSubscribedRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { buildMediaPath, MEDIA_MAX_BYTES } from '@/lib/storage/upload-media';
import {
  checkRateLimitDistributed,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      bucket?: unknown;
      fileName?: unknown;
      sizeBytes?: unknown;
    } | null;

    const bucket = body?.bucket;
    if (bucket !== 'chat-media' && bucket !== 'flow-media') {
      return NextResponse.json({ error: 'Invalid media bucket' }, { status: 400 });
    }

    const ctx = await requireSubscribedRole(
      'agent',
      bucket === 'flow-media' ? 'feature_advanced_flows' : 'feature_shared_inbox'
    );

    const limit = await checkRateLimitDistributed(
      `media-reserve:${ctx.accountId}`,
      RATE_LIMITS.whatsappMedia
    );
    if (!limit.success) return rateLimitResponse(limit);

    const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
    const sizeBytes = typeof body?.sizeBytes === 'number' ? Math.trunc(body.sizeBytes) : 0;

    if (!fileName) {
      return NextResponse.json({ error: 'fileName is required' }, { status: 400 });
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MEDIA_MAX_BYTES) {
      return NextResponse.json(
        { error: `File size must be between 1 byte and ${MEDIA_MAX_BYTES} bytes.` },
        { status: 400 }
      );
    }

    const objectPath = buildMediaPath(ctx.accountId, fileName);
    const admin = supabaseAdmin();

    const { data: resRow, error: resErr } = await admin.rpc('reserve_media_upload', {
      p_account_id: ctx.accountId,
      p_bucket_id: bucket,
      p_object_path: objectPath,
      p_requested_bytes: sizeBytes,
      p_user_id: ctx.userId,
    });

    if (resErr || !resRow) {
      if (resErr?.code === 'P0001') {
        return NextResponse.json(
          { error: resErr.message, code: 'QUOTA_EXCEEDED' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: resErr?.message || 'Could not reserve media quota' },
        { status: 400 }
      );
    }

    const { data: signed, error: signErr } = await admin.storage
      .from(bucket)
      .createSignedUploadUrl(objectPath);

    if (signErr || !signed) {
      await admin.rpc('release_media_upload', {
        p_reservation_id: resRow.id,
        p_account_id: ctx.accountId,
      });
      return NextResponse.json(
        { error: signErr?.message || 'Could not generate signed upload URL' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      reservationId: resRow.id,
      path: objectPath,
      token: signed.token,
      signedUrl: signed.signedUrl,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
