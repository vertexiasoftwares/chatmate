import { NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/cron/auth';
import { processWebhookEventBatch } from '@/lib/whatsapp/webhook-worker';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  const stats = await processWebhookEventBatch({
    maxEvents: 10,
    timeBudgetMs: 45_000,
  });

  const { data: cleaned } = await supabaseAdmin().rpc('cleanup_old_webhook_events', {
    p_retention_days: 14,
  });

  return NextResponse.json({
    ok: true,
    webhook_events: stats,
    cleaned_events: cleaned ?? 0,
  });
}
