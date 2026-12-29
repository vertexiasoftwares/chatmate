-- ============================================================
-- 089_broadcast_delivery_queue.sql
-- Persistent broadcast delivery queue, atomic job claiming,
-- lease recovery, retry/backoff, pause/cancel/resume
-- ============================================================

ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS skipped_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unconfirmed_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE public.broadcast_recipients
  ADD COLUMN IF NOT EXISTS processing_locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processing_lease_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS last_error_code TEXT,
  ADD COLUMN IF NOT EXISTS ambiguous_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_queue
  ON public.broadcast_recipients(broadcast_id, status, next_attempt_at)
  WHERE status IN ('pending', 'processing');

-- Drop old status check constraints if present and widen for queue states
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname, conrelid::regclass::text AS tbl
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid IN ('public.broadcasts'::regclass, 'public.broadcast_recipients'::regclass)
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE public.broadcasts
  ADD CONSTRAINT broadcasts_status_check
  CHECK (status IN ('draft', 'sending', 'paused', 'cancelled', 'sent', 'failed', 'completed'));

ALTER TABLE public.broadcast_recipients
  ADD CONSTRAINT broadcast_recipients_status_check
  CHECK (status IN ('pending', 'processing', 'sent', 'delivered', 'read', 'replied', 'failed', 'skipped', 'unconfirmed'));

CREATE OR REPLACE FUNCTION public._bcast_cols_for_status(s TEXT)
RETURNS TEXT[] AS $$
BEGIN
  IF s IN ('pending', 'processing') THEN RETURN ARRAY[]::TEXT[]; END IF;
  IF s = 'sent'        THEN RETURN ARRAY['sent_count']; END IF;
  IF s = 'delivered'   THEN RETURN ARRAY['sent_count','delivered_count']; END IF;
  IF s = 'read'        THEN RETURN ARRAY['sent_count','delivered_count','read_count']; END IF;
  IF s = 'replied'     THEN RETURN ARRAY['sent_count','delivered_count','read_count','replied_count']; END IF;
  IF s = 'failed'      THEN RETURN ARRAY['failed_count']; END IF;
  IF s = 'skipped'     THEN RETURN ARRAY['skipped_count']; END IF;
  IF s = 'unconfirmed' THEN RETURN ARRAY['unconfirmed_count']; END IF;
  RETURN ARRAY[]::TEXT[];
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Recover expired processing leases and claim a bounded, multi-tenant-fair
-- batch of pending recipient jobs using FOR UPDATE SKIP LOCKED.
CREATE OR REPLACE FUNCTION public.claim_broadcast_jobs(
  p_batch_size INTEGER DEFAULT 20,
  p_lease_seconds INTEGER DEFAULT 90
) RETURNS TABLE (
  recipient_id UUID,
  broadcast_id UUID,
  account_id UUID,
  contact_id UUID,
  phone TEXT,
  template_name TEXT,
  template_language TEXT,
  template_params JSONB,
  attempt_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lease TIMESTAMPTZ := v_now + make_interval(secs => GREATEST(15, p_lease_seconds));
BEGIN
  -- 1. Recover stale processing leases where worker crashed/timed out
  UPDATE public.broadcast_recipients r
  SET status = 'pending',
      processing_locked_at = NULL,
      processing_lease_until = NULL
  WHERE r.status = 'processing'
    AND r.processing_lease_until IS NOT NULL
    AND r.processing_lease_until <= v_now;

  -- 2. Claim next due batch with fair per-account ordering & SKIP LOCKED
  RETURN QUERY
  WITH candidates AS (
    SELECT
      r.id AS rec_id,
      b.id AS bcast_id,
      b.account_id AS acct_id,
      r.contact_id AS cont_id,
      c.phone AS cont_phone,
      b.template_name AS tpl_name,
      b.template_language AS tpl_lang,
      r.template_params AS tpl_params,
      row_number() OVER (PARTITION BY b.account_id ORDER BY r.next_attempt_at ASC, r.id ASC) AS acct_rn
    FROM public.broadcast_recipients r
    JOIN public.broadcasts b ON b.id = r.broadcast_id
    JOIN public.contacts c ON c.id = r.contact_id
    WHERE b.status = 'sending'
      AND r.status = 'pending'
      AND r.next_attempt_at <= v_now
    ORDER BY acct_rn ASC, r.next_attempt_at ASC, r.id ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 100))
    FOR UPDATE OF r SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.broadcast_recipients r
    SET status = 'processing',
        processing_locked_at = v_now,
        processing_lease_until = v_lease,
        attempt_count = r.attempt_count + 1
    FROM candidates cand
    WHERE r.id = cand.rec_id
    RETURNING
      r.id,
      cand.bcast_id,
      cand.acct_id,
      cand.cont_id,
      cand.cont_phone,
      cand.tpl_name,
      cand.tpl_lang,
      cand.tpl_params,
      r.attempt_count
  )
  SELECT * FROM claimed;
END;
$$;

ALTER FUNCTION public.claim_broadcast_jobs(INTEGER, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_broadcast_jobs(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_broadcast_jobs(INTEGER, INTEGER) TO service_role;
