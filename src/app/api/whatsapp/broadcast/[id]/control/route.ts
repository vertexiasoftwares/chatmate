import { NextResponse, after } from 'next/server';
import { requireRole, requireSubscribedRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { processBroadcastQueueBatch } from '@/lib/whatsapp/broadcast-worker';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
    } | null;
    const action = body?.action;

    if (action !== 'pause' && action !== 'cancel' && action !== 'resume') {
      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }

    // Pause and cancel remain available even if subscription expired; resume requires active subscription.
    const ctx =
      action === 'resume'
        ? await requireSubscribedRole('agent', 'feature_shared_inbox')
        : await requireRole('agent');

    const admin = supabaseAdmin();
    const { data: broadcast, error: fetchErr } = await admin
      .from('broadcasts')
      .select('id, status')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    if (fetchErr || !broadcast) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    if (action === 'pause') {
      await admin
        .from('broadcasts')
        .update({ status: 'paused', paused_at: new Date().toISOString() })
        .eq('id', id)
        .eq('account_id', ctx.accountId);
      return NextResponse.json({ ok: true, status: 'paused' });
    }

    if (action === 'cancel') {
      await admin
        .from('broadcasts')
        .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
        .eq('id', id)
        .eq('account_id', ctx.accountId);

      await admin
        .from('broadcast_recipients')
        .update({
          status: 'skipped',
          error_message: 'Cancelled by user',
          processing_locked_at: null,
          processing_lease_until: null,
        })
        .eq('broadcast_id', id)
        .in('status', ['pending', 'processing']);

      await admin.rpc('release_broadcast_quota', { p_broadcast_id: id });
      return NextResponse.json({ ok: true, status: 'cancelled' });
    }

    // Resume / start server-side queued processing
    await admin
      .from('broadcasts')
      .update({ status: 'sending', paused_at: null })
      .eq('id', id)
      .eq('account_id', ctx.accountId);

    after(() => processBroadcastQueueBatch({ maxJobs: 20, timeBudgetMs: 45_000 }));

    return NextResponse.json({ ok: true, status: 'sending' }, { status: 202 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
