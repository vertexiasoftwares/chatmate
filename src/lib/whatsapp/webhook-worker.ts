import { createHash } from 'node:crypto';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { parseAppSecrets, type WebhookSigner } from '@/lib/whatsapp/webhook-signature';
import { processWebhook } from '@/lib/whatsapp/webhook-processor';

type WebhookBody = Parameters<typeof processWebhook>[0];

interface ClaimedWebhookEvent {
  id: string;
  dedupe_key: string;
  payload: WebhookBody;
  signer_secret_hash: string | null;
  has_other_apps: boolean;
  attempt_count: number;
}

const MAX_ATTEMPTS = 3;

function resolveSigner(secretHash: string | null, hasOtherApps: boolean): WebhookSigner {
  const secrets = parseAppSecrets(process.env.META_APP_SECRET);
  if (secretHash) {
    for (const s of secrets) {
      const h = createHash('sha256').update(s).digest('hex');
      if (h === secretHash) {
        return { secret: s, hasOtherApps };
      }
    }
  }
  return { secret: secrets[0] ?? '', hasOtherApps };
}

export interface WebhookWorkerStats {
  claimed: number;
  processed: number;
  retried: number;
  failed: number;
}

export async function processWebhookEventBatch(opts?: {
  maxEvents?: number;
  timeBudgetMs?: number;
}): Promise<WebhookWorkerStats> {
  const maxEvents = opts?.maxEvents ?? 10;
  const timeBudgetMs = opts?.timeBudgetMs ?? 45_000;
  const start = Date.now();
  const db = supabaseAdmin();

  const stats: WebhookWorkerStats = {
    claimed: 0,
    processed: 0,
    retried: 0,
    failed: 0,
  };

  const { data: rows, error: claimErr } = await db.rpc('claim_webhook_events', {
    p_batch_size: maxEvents,
    p_lease_seconds: 90,
  });

  if (claimErr || !rows || rows.length === 0) {
    return stats;
  }

  const events = rows as ClaimedWebhookEvent[];
  stats.claimed = events.length;

  for (const ev of events) {
    if (Date.now() - start >= timeBudgetMs) {
      await db
        .from('webhook_inbound_events')
        .update({
          status: 'pending',
          processing_locked_at: null,
          processing_lease_until: null,
        })
        .eq('id', ev.id)
        .eq('status', 'processing');
      continue;
    }

    try {
      const signer = resolveSigner(ev.signer_secret_hash, ev.has_other_apps);
      await processWebhook(ev.payload, signer);

      await db
        .from('webhook_inbound_events')
        .update({
          status: 'processed',
          processed_at: new Date().toISOString(),
          last_error: null,
          processing_locked_at: null,
          processing_lease_until: null,
        })
        .eq('id', ev.id);
      stats.processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Webhook processing failed';
      if (ev.attempt_count < MAX_ATTEMPTS) {
        const backoffMs = Math.min(300_000, 15_000 * 2 ** Math.max(0, ev.attempt_count - 1));
        await db
          .from('webhook_inbound_events')
          .update({
            status: 'pending',
            next_attempt_at: new Date(Date.now() + backoffMs).toISOString(),
            last_error: msg,
            processing_locked_at: null,
            processing_lease_until: null,
          })
          .eq('id', ev.id);
        stats.retried++;
      } else {
        await db
          .from('webhook_inbound_events')
          .update({
            status: 'failed',
            last_error: msg,
            processing_locked_at: null,
            processing_lease_until: null,
          })
          .eq('id', ev.id);
        stats.failed++;
      }
    }
  }

  return stats;
}
