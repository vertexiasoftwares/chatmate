import { supabaseAdmin } from '@/lib/flows/admin-client';
import { sendTemplateMessage } from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import {
  isRecipientNotAllowedError,
  phoneVariants,
} from '@/lib/whatsapp/phone-utils';
import { resolveTemplateRow } from '@/lib/whatsapp/template-body';
import { isWorkspaceSubscriptionActive } from '@/lib/subscriptions/guard';
import {
  checkMarketingConsentForPhone,
  isTemplatePromotional,
} from '@/lib/whatsapp/consent';
import { finalizeBroadcastStatus } from '@/lib/whatsapp/broadcast-core';

interface ClaimedJob {
  recipient_id: string;
  broadcast_id: string;
  account_id: string;
  contact_id: string;
  phone: string;
  template_name: string;
  template_language: string;
  template_params: unknown;
  attempt_count: number;
  lease_token: string;
}

const MAX_ATTEMPTS = 3;

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|rate limit|too many requests/i.test(msg);
}

function computeBackoffMs(attemptCount: number): number {
  const base = Math.min(300_000, 15_000 * 2 ** Math.max(0, attemptCount - 1));
  const jitter = Math.floor(Math.random() * 5_000);
  return base + jitter;
}

export interface BroadcastWorkerStats {
  claimed: number;
  sent: number;
  skipped: number;
  retried: number;
  unconfirmed: number;
  failed: number;
  pausedInactive: number;
}

/**
 * Process a single bounded batch of queued broadcast recipient jobs.
 * Designed to run inside `/api/broadcasts/cron` or `after()` with a
 * strict execution time budget so one campaign never starves others or
 * hits Vercel serverless function timeouts.
 */
export async function processBroadcastQueueBatch(opts?: {
  maxJobs?: number;
  timeBudgetMs?: number;
}): Promise<BroadcastWorkerStats> {
  const maxJobs = opts?.maxJobs ?? 20;
  const timeBudgetMs = opts?.timeBudgetMs ?? 45_000;
  const start = Date.now();
  const db = supabaseAdmin();

  const stats: BroadcastWorkerStats = {
    claimed: 0,
    sent: 0,
    skipped: 0,
    retried: 0,
    unconfirmed: 0,
    failed: 0,
    pausedInactive: 0,
  };

  const { data: rawJobs, error: claimErr } = await db.rpc('claim_broadcast_jobs', {
    p_batch_size: maxJobs,
    p_lease_seconds: 90,
  });

  if (claimErr || !rawJobs || rawJobs.length === 0) {
    return stats;
  }

  const jobs = rawJobs as ClaimedJob[];
  stats.claimed = jobs.length;

  const activeCache = new Map<string, boolean>();
  const configCache = new Map<
    string,
    { phoneNumberId: string; accessToken: string } | null
  >();
  const touchedBroadcasts = new Set<string>();

  for (const job of jobs) {
    if (Date.now() - start >= timeBudgetMs) {
      // Release remaining claimed jobs back to pending without burning attempts
      await db
        .from('broadcast_recipients')
        .update({
          status: 'pending',
          processing_locked_at: null,
          processing_lease_until: null,
        })
        .eq('id', job.recipient_id)
        .eq('status', 'processing');
      continue;
    }

    touchedBroadcasts.add(job.broadcast_id);

    // 1. Re-check workspace subscription immediately before sending
    let isActive = activeCache.get(job.account_id);
    if (isActive === undefined) {
      isActive = await isWorkspaceSubscriptionActive(job.account_id, db);
      activeCache.set(job.account_id, isActive);
    }

    if (!isActive) {
      await db
        .from('broadcasts')
        .update({ status: 'paused', paused_at: new Date().toISOString() })
        .eq('id', job.broadcast_id)
        .eq('status', 'sending');

      await db
        .from('broadcast_recipients')
        .update({
          status: 'pending',
          processing_locked_at: null,
          processing_lease_until: null,
        })
        .eq('id', job.recipient_id);

      stats.pausedInactive++;
      continue;
    }

    // 2. Load WhatsApp config & template
    let cfg = configCache.get(job.account_id);
    if (cfg === undefined) {
      const { data: cfgRow } = await db
        .from('whatsapp_config')
        .select('phone_number_id, access_token')
        .eq('account_id', job.account_id)
        .maybeSingle();
      cfg = cfgRow
        ? {
            phoneNumberId: cfgRow.phone_number_id,
            accessToken: decrypt(cfgRow.access_token),
          }
        : null;
      configCache.set(job.account_id, cfg);
    }

    if (!cfg) {
      await db
        .from('broadcast_recipients')
        .update({
          status: 'failed',
          error_message: 'WhatsApp not configured',
          processing_locked_at: null,
          processing_lease_until: null,
        })
        .eq('id', job.recipient_id);
      stats.failed++;
      continue;
    }

    const resolvedTpl = await resolveTemplateRow(
      db,
      job.account_id,
      job.template_name,
      job.template_language
    );

    // 3. Re-check marketing consent immediately before sending
    if (isTemplatePromotional(resolvedTpl.row?.category)) {
      const consent = await checkMarketingConsentForPhone(db, job.account_id, job.phone);
      if (!consent.allowed) {
        await db
          .from('broadcast_recipients')
          .update({
            status: 'skipped',
            error_message:
              consent.reason === 'opted_out'
                ? 'Skipped: recipient opted out'
                : 'Skipped: missing marketing consent',
            processing_locked_at: null,
            processing_lease_until: null,
          })
          .eq('id', job.recipient_id);
        stats.skipped++;
        continue;
      }
    }

    // 4. Atomic dispatch fence before calling Meta (prevents stale lease / paused / cancelled dispatch)
    const { data: canDispatch } = await db.rpc('begin_broadcast_recipient_dispatch', {
      p_recipient_id: job.recipient_id,
      p_lease_token: job.lease_token,
    });
    if (!canDispatch) {
      continue;
    }

    // 5. Attempt send with bounded 429 retry / ambiguous outcome protection
    const params = Array.isArray(job.template_params)
      ? (job.template_params as string[])
      : [];
    let sentMessageId: string | null = null;
    let lastErr: unknown = null;

    for (const variant of phoneVariants(job.phone)) {
      try {
        const res = await sendTemplateMessage({
          phoneNumberId: cfg.phoneNumberId,
          accessToken: cfg.accessToken,
          to: variant,
          accountId: job.account_id,
          templateName: job.template_name,
          language: resolvedTpl.language,
          template: resolvedTpl.row ?? undefined,
          params,
        });
        sentMessageId = res.messageId;
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : '';
        if (!isRecipientNotAllowedError(msg)) break;
      }
    }

    if (sentMessageId) {
      await db
        .from('broadcast_recipients')
        .update({
          status: 'sent',
          sent_at: new Date().toISOString(),
          whatsapp_message_id: sentMessageId,
          error_message: null,
          processing_locked_at: null,
          processing_lease_until: null,
          processing_lease_token: null,
        })
        .eq('id', job.recipient_id);
      stats.sent++;
    } else if (isRateLimitError(lastErr) && job.attempt_count < MAX_ATTEMPTS) {
      const nextAt = new Date(Date.now() + computeBackoffMs(job.attempt_count)).toISOString();
      await db
        .from('broadcast_recipients')
        .update({
          status: 'pending',
          next_attempt_at: nextAt,
          error_message: lastErr instanceof Error ? lastErr.message : 'Rate limited (429)',
          processing_locked_at: null,
          processing_lease_until: null,
          processing_lease_token: null,
        })
        .eq('id', job.recipient_id);
      stats.retried++;
    } else {
      // Do NOT blindly retry 5xx or timeouts after dispatch_started_at is stamped
      const msg = lastErr instanceof Error ? lastErr.message : 'Unknown error';
      const isDefinitiveClientReject = /\b40[0-9]\b|invalid|not registered|template/i.test(msg);
      if (isDefinitiveClientReject) {
        await db
          .from('broadcast_recipients')
          .update({
            status: 'failed',
            error_message: msg,
            processing_locked_at: null,
            processing_lease_until: null,
            processing_lease_token: null,
          })
          .eq('id', job.recipient_id);
        stats.failed++;
      } else {
        await db
          .from('broadcast_recipients')
          .update({
            status: 'unconfirmed',
            ambiguous_at: new Date().toISOString(),
            error_message: msg,
            processing_locked_at: null,
            processing_lease_until: null,
            processing_lease_token: null,
          })
          .eq('id', job.recipient_id);
        stats.unconfirmed++;
      }
    }
  }

  for (const bid of touchedBroadcasts) {
    const { count: remaining } = await db
      .from('broadcast_recipients')
      .select('*', { count: 'exact', head: true })
      .eq('broadcast_id', bid)
      .in('status', ['pending', 'processing']);

    if ((remaining ?? 0) === 0) {
      await finalizeBroadcastStatus(db, bid);
    }
  }

  return stats;
}
