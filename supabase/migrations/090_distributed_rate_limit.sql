-- ============================================================
-- 090_distributed_rate_limit.sql
-- Shared PostgreSQL-backed atomic rate limiter
-- ============================================================

CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  key_hash TEXT PRIMARY KEY,
  count INTEGER NOT NULL CHECK (count >= 0),
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_reset_at
  ON public.rate_limit_buckets(reset_at);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limit_buckets FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_key_hash TEXT,
  p_limit INTEGER,
  p_window_ms INTEGER
) RETURNS TABLE (
  allowed BOOLEAN,
  remaining INTEGER,
  reset_at_ms BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_new_reset TIMESTAMPTZ := v_now + (GREATEST(1000, p_window_ms) || ' milliseconds')::interval;
  v_count INTEGER;
  v_reset TIMESTAMPTZ;
BEGIN
  INSERT INTO public.rate_limit_buckets (key_hash, count, reset_at)
  VALUES (p_key_hash, 1, v_new_reset)
  ON CONFLICT (key_hash) DO UPDATE
  SET count = CASE
        WHEN public.rate_limit_buckets.reset_at <= v_now THEN 1
        ELSE public.rate_limit_buckets.count + 1
      END,
      reset_at = CASE
        WHEN public.rate_limit_buckets.reset_at <= v_now THEN v_new_reset
        ELSE public.rate_limit_buckets.reset_at
      END
  RETURNING public.rate_limit_buckets.count, public.rate_limit_buckets.reset_at
  INTO v_count, v_reset;

  allowed := v_count <= p_limit;
  remaining := GREATEST(0, p_limit - v_count);
  reset_at_ms := (EXTRACT(EPOCH FROM v_reset) * 1000)::bigint;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_expired_rate_limits()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.rate_limit_buckets
  WHERE reset_at <= NOW() - INTERVAL '5 minutes';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

ALTER FUNCTION public.cleanup_expired_rate_limits() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cleanup_expired_rate_limits() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_rate_limits() TO service_role;
