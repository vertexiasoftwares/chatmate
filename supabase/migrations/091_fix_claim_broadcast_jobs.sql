-- ============================================================
-- 091_fix_claim_broadcast_jobs.sql
-- Separate window ranking CTE from FOR UPDATE SKIP LOCKED
-- ============================================================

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

  -- 2. Rank pending jobs fairly per account, then lock & claim with SKIP LOCKED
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
