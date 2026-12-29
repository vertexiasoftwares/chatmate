-- ============================================================
-- 093_webhook_inbound_inbox.sql
-- Durable inbound WhatsApp webhook inbox, deduplication, and
-- bounded worker claiming
-- ============================================================

CREATE TABLE IF NOT EXISTS public.webhook_inbound_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  signer_secret_hash TEXT,
  has_other_apps BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processing_locked_at TIMESTAMPTZ,
  processing_lease_until TIMESTAMPTZ,
  last_error TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_inbound_events_queue
  ON public.webhook_inbound_events(status, next_attempt_at)
  WHERE status IN ('pending', 'processing');

ALTER TABLE public.webhook_inbound_events ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.webhook_inbound_events;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.webhook_inbound_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.webhook_inbound_events FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_webhook_events(
  p_batch_size INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 90
) RETURNS SETOF public.webhook_inbound_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lease TIMESTAMPTZ := v_now + make_interval(secs => GREATEST(15, p_lease_seconds));
BEGIN
  UPDATE public.webhook_inbound_events
  SET status = 'pending',
      processing_locked_at = NULL,
      processing_lease_until = NULL
  WHERE status = 'processing'
    AND processing_lease_until IS NOT NULL
    AND processing_lease_until <= v_now;

  RETURN QUERY
  WITH candidates AS (
    SELECT id
    FROM public.webhook_inbound_events
    WHERE status = 'pending'
      AND next_attempt_at <= v_now
    ORDER BY next_attempt_at ASC, created_at ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 50))
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.webhook_inbound_events e
    SET status = 'processing',
        processing_locked_at = v_now,
        processing_lease_until = v_lease,
        attempt_count = e.attempt_count + 1
    FROM candidates c
    WHERE e.id = c.id
    RETURNING e.*
  )
  SELECT * FROM claimed;
END;
$$;

ALTER FUNCTION public.claim_webhook_events(INTEGER, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_webhook_events(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_webhook_events(INTEGER, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_old_webhook_events(
  p_retention_days INTEGER DEFAULT 14
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.webhook_inbound_events
  WHERE (status = 'processed' AND processed_at <= NOW() - make_interval(days => GREATEST(1, p_retention_days)))
     OR (status = 'failed' AND updated_at <= NOW() - INTERVAL '30 days');
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

ALTER FUNCTION public.cleanup_old_webhook_events(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cleanup_old_webhook_events(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_old_webhook_events(INTEGER) TO service_role;
