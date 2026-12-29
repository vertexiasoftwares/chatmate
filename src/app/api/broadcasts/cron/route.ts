import { NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/cron/auth';
import { processBroadcastQueueBatch } from '@/lib/whatsapp/broadcast-worker';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  const stats = await processBroadcastQueueBatch({
    maxJobs: 20,
    timeBudgetMs: 45_000,
  });

  const admin = supabaseAdmin();
  const [rateCleaned, mediaCleaned] = await Promise.all([
    admin.rpc('cleanup_expired_rate_limits'),
    admin.rpc('cleanup_expired_media_reservations'),
  ]);

  return NextResponse.json({
    ok: true,
    broadcasts: stats,
    cleaned_rate_limits: rateCleaned.data ?? 0,
    cleaned_media_reservations: mediaCleaned.data ?? 0,
  });
}
