-- ============================================================
-- 092_broadcast_dispatch_fencing_and_refund.sql
-- Dispatch fencing, lease tokens, safe lease recovery, and
-- accurate cancellation quota reconciliation
-- ============================================================

ALTER TABLE public.broadcast_recipients
  ADD COLUMN IF NOT EXISTS dispatch_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processing_lease_token UUID;

-- 1. Safe lease recovery:
--    - If dispatch_started_at IS NULL, worker never called Meta -> safe to requeue 'pending'
--    - If dispatch_started_at IS NOT NULL, Meta may have accepted -> mark 'unconfirmed' (never blind-retry)
DROP FUNCTION IF EXISTS public.claim_broadcast_jobs(INTEGER, INTEGER);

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
  attempt_count INTEGER,
  lease_token UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lease TIMESTAMPTZ := v_now + make_interval(secs => GREATEST(15, p_lease_seconds));
BEGIN
  -- Recover expired leases where dispatch NEVER started
  UPDATE public.broadcast_recipients r
  SET status = 'pending',
      processing_locked_at = NULL,
      processing_lease_until = NULL,
      processing_lease_token = NULL
  WHERE r.status = 'processing'
    AND r.processing_lease_until IS NOT NULL
    AND r.processing_lease_until <= v_now
    AND r.dispatch_started_at IS NULL;

  -- Fence expired leases where dispatch ALREADY started -> 'unconfirmed'
  UPDATE public.broadcast_recipients r
  SET status = 'unconfirmed',
      ambiguous_at = COALESCE(r.ambiguous_at, v_now),
      error_message = COALESCE(r.error_message, 'Worker lease expired after provider dispatch started'),
      processing_locked_at = NULL,
      processing_lease_until = NULL,
      processing_lease_token = NULL
  WHERE r.status = 'processing'
    AND r.processing_lease_until IS NOT NULL
    AND r.processing_lease_until <= v_now
    AND r.dispatch_started_at IS NOT NULL;

  -- Rank pending jobs fairly per account, then lock & claim with SKIP LOCKED
  RETURN QUERY
  WITH ranked AS (
    SELECT
      r.id AS rec_id,
      b.id AS bcast_id,
      b.account_id AS acct_id,
      r.contact_id AS cont_id,
      c.phone AS cont_phone,
      b.template_name AS tpl_name,
      b.template_language AS tpl_lang,
      r.template_params AS tpl_params,
      r.next_attempt_at AS next_at,
      row_number() OVER (PARTITION BY b.account_id ORDER BY r.next_attempt_at ASC, r.id ASC) AS acct_rn
    FROM public.broadcast_recipients r
    JOIN public.broadcasts b ON b.id = r.broadcast_id
    JOIN public.contacts c ON c.id = r.contact_id
    WHERE b.status = 'sending'
      AND r.status = 'pending'
      AND r.next_attempt_at <= v_now
  ),
  candidates AS (
    SELECT
      rk.rec_id,
      rk.bcast_id,
      rk.acct_id,
      rk.cont_id,
      rk.cont_phone,
      rk.tpl_name,
      rk.tpl_lang,
      rk.tpl_params
    FROM ranked rk
    JOIN public.broadcast_recipients r ON r.id = rk.rec_id
    WHERE r.status = 'pending'
    ORDER BY rk.acct_rn ASC, rk.next_at ASC, rk.rec_id ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 100))
    FOR UPDATE OF r SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.broadcast_recipients r
    SET status = 'processing',
        processing_locked_at = v_now,
        processing_lease_until = v_lease,
        processing_lease_token = gen_random_uuid(),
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
      r.attempt_count,
      r.processing_lease_token
  )
  SELECT * FROM claimed;
END;
$$;

ALTER FUNCTION public.claim_broadcast_jobs(INTEGER, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_broadcast_jobs(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_broadcast_jobs(INTEGER, INTEGER) TO service_role;

-- 2. Atomic dispatch fence: worker MUST call this before calling Meta.
--    Returns TRUE and stamps dispatch_started_at ONLY if lease is valid
--    and parent broadcast is still 'sending'.
CREATE OR REPLACE FUNCTION public.begin_broadcast_recipient_dispatch(
  p_recipient_id UUID,
  p_lease_token UUID
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated UUID;
BEGIN
  UPDATE public.broadcast_recipients r
  SET dispatch_started_at = NOW()
  FROM public.broadcasts b
  WHERE r.id = p_recipient_id
    AND b.id = r.broadcast_id
    AND b.status = 'sending'
    AND r.status = 'processing'
    AND r.processing_lease_token = p_lease_token
    AND r.processing_lease_until > NOW()
  RETURNING r.id INTO v_updated;

  RETURN v_updated IS NOT NULL;
END;
$$;

ALTER FUNCTION public.begin_broadcast_recipient_dispatch(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.begin_broadcast_recipient_dispatch(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.begin_broadcast_recipient_dispatch(UUID, UUID) TO service_role;

-- 3. Transactional quota reconciliation on full or partial cancellation:
--    Only unattempted recipients (dispatch_started_at IS NULL and not in
--    sent/delivered/read/replied/failed/unconfirmed) are refunded.
--    Idempotent: repeated calls never refund twice.
CREATE OR REPLACE FUNCTION public.release_broadcast_quota(
  p_broadcast_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_account_id UUID;
  v_attempted INTEGER;
BEGIN
  SELECT account_id INTO v_account_id
  FROM public.broadcasts
  WHERE id = p_broadcast_id;

  IF v_account_id IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('broadcast_quota:' || v_account_id::text));

  SELECT count(*)::integer INTO v_attempted
  FROM public.broadcast_recipients
  WHERE broadcast_id = p_broadcast_id
    AND (
      dispatch_started_at IS NOT NULL
      OR status IN ('sent', 'delivered', 'read', 'replied', 'failed', 'unconfirmed')
    );

  IF v_attempted = 0 THEN
    UPDATE public.broadcast_quota_reservations
    SET status = 'released',
        reserved_slots = 0
    WHERE broadcast_id = p_broadcast_id;
  ELSE
    UPDATE public.broadcast_quota_reservations
    SET reserved_slots = LEAST(reserved_slots, v_attempted),
        status = 'reserved'
    WHERE broadcast_id = p_broadcast_id
      AND status = 'reserved';
  END IF;
END;
$$;

ALTER FUNCTION public.release_broadcast_quota(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_broadcast_quota(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_broadcast_quota(UUID) TO authenticated, service_role;
