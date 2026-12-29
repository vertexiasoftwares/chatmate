-- ============================================================
-- 082_broadcast_quota_accounting.sql
-- Subscription-period-based monthly broadcast recipient slots
-- with concurrency-safe reservations and idempotency
-- ============================================================

CREATE TABLE IF NOT EXISTS public.broadcast_quota_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  broadcast_id UUID NOT NULL UNIQUE REFERENCES public.broadcasts(id) ON DELETE CASCADE,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  reserved_slots INTEGER NOT NULL CHECK (reserved_slots >= 0),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broadcast_quota_account_period
  ON public.broadcast_quota_reservations(account_id, period_start, status);

ALTER TABLE public.broadcast_quota_reservations ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.broadcast_quota_reservations;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.broadcast_quota_reservations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.broadcast_quota_reservations FROM anon, authenticated;
GRANT SELECT ON public.broadcast_quota_reservations TO authenticated;

DROP POLICY IF EXISTS broadcast_quota_reservations_select ON public.broadcast_quota_reservations;
CREATE POLICY broadcast_quota_reservations_select
  ON public.broadcast_quota_reservations
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id) OR public.is_platform_admin(auth.uid()));

-- Compute current 30-day usage window anchored to subscription starts_at
-- so early renewals do not prematurely reset the current window.
CREATE OR REPLACE FUNCTION public.current_billing_window(
  p_account_id UUID
) RETURNS TABLE (period_start TIMESTAMPTZ, period_end TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_starts_at TIMESTAMPTZ;
  v_now TIMESTAMPTZ := NOW();
  v_window_idx INTEGER;
BEGIN
  SELECT starts_at INTO v_starts_at
  FROM public.account_subscriptions
  WHERE account_id = p_account_id;

  IF v_starts_at IS NULL THEN
    period_start := date_trunc('day', v_now);
    period_end := period_start + INTERVAL '30 days';
    RETURN NEXT;
    RETURN;
  END IF;

  v_window_idx := GREATEST(0, floor(EXTRACT(EPOCH FROM (v_now - v_starts_at)) / (30 * 86400))::integer);
  period_start := v_starts_at + (v_window_idx * INTERVAL '30 days');
  period_end := period_start + INTERVAL '30 days';
  RETURN NEXT;
END;
$$;

ALTER FUNCTION public.current_billing_window(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.current_billing_window(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_billing_window(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reserve_broadcast_quota(
  p_account_id UUID,
  p_broadcast_id UUID,
  p_slot_count INTEGER
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.broadcast_quota_reservations%ROWTYPE;
  v_win RECORD;
  v_allowed INTEGER;
  v_used INTEGER;
BEGIN
  IF p_slot_count IS NULL OR p_slot_count < 0 THEN
    RAISE EXCEPTION 'Invalid slot count' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('broadcast_quota:' || p_account_id::text));

  IF NOT public.is_subscription_active(p_account_id) THEN
    RAISE EXCEPTION 'Active subscription required for broadcasts (SUBSCRIPTION_INACTIVE)'
      USING ERRCODE = '42501', DETAIL = 'SUBSCRIPTION_INACTIVE';
  END IF;

  SELECT * INTO v_win FROM public.current_billing_window(p_account_id);
  v_allowed := COALESCE((public.get_account_entitlements(p_account_id) ->> 'max_monthly_broadcast_recipients')::integer, 5000);

  -- Idempotent per broadcast_id
  SELECT * INTO v_existing
  FROM public.broadcast_quota_reservations
  WHERE broadcast_id = p_broadcast_id
  FOR UPDATE;

  IF FOUND AND v_existing.status = 'reserved' THEN
    SELECT COALESCE(SUM(reserved_slots), 0)::integer INTO v_used
    FROM public.broadcast_quota_reservations
    WHERE account_id = p_account_id
      AND period_start = v_win.period_start
      AND status = 'reserved';

    RETURN jsonb_build_object(
      'used', v_used,
      'allowed', v_allowed,
      'remaining', GREATEST(0, v_allowed - v_used),
      'period_start', v_win.period_start,
      'period_end', v_win.period_end
    );
  END IF;

  SELECT COALESCE(SUM(reserved_slots), 0)::integer INTO v_used
  FROM public.broadcast_quota_reservations
  WHERE account_id = p_account_id
    AND period_start = v_win.period_start
    AND status = 'reserved';

  IF (v_used + p_slot_count) > v_allowed THEN
    RAISE EXCEPTION 'Monthly broadcast recipient limit exceeded (% + % > %)',
      v_used, p_slot_count, v_allowed
      USING ERRCODE = 'P0001', DETAIL = 'BROADCAST_QUOTA_EXCEEDED';
  END IF;

  INSERT INTO public.broadcast_quota_reservations (
    account_id, broadcast_id, period_start, period_end, reserved_slots, status
  ) VALUES (
    p_account_id, p_broadcast_id, v_win.period_start, v_win.period_end, p_slot_count, 'reserved'
  )
  ON CONFLICT (broadcast_id) DO UPDATE
  SET reserved_slots = EXCLUDED.reserved_slots,
      period_start = EXCLUDED.period_start,
      period_end = EXCLUDED.period_end,
      status = 'reserved';

  v_used := v_used + p_slot_count;

  RETURN jsonb_build_object(
    'used', v_used,
    'allowed', v_allowed,
    'remaining', GREATEST(0, v_allowed - v_used),
    'period_start', v_win.period_start,
    'period_end', v_win.period_end
  );
END;
$$;

ALTER FUNCTION public.reserve_broadcast_quota(UUID, UUID, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reserve_broadcast_quota(UUID, UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_broadcast_quota(UUID, UUID, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.release_broadcast_quota(
  p_broadcast_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_attempted INTEGER;
BEGIN
  SELECT count(*) INTO v_attempted
  FROM public.broadcast_recipients
  WHERE broadcast_id = p_broadcast_id
    AND status <> 'pending';

  IF v_attempted = 0 THEN
    UPDATE public.broadcast_quota_reservations
    SET status = 'released', reserved_slots = 0
    WHERE broadcast_id = p_broadcast_id;
  ELSE
    UPDATE public.broadcast_quota_reservations
    SET reserved_slots = LEAST(reserved_slots, v_attempted)
    WHERE broadcast_id = p_broadcast_id AND status = 'reserved';
  END IF;
END;
$$;

ALTER FUNCTION public.release_broadcast_quota(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_broadcast_quota(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_broadcast_quota(UUID) TO authenticated, service_role;

-- Trigger on broadcast_recipients so direct client/API inserts also
-- reserve slots atomically and cannot bypass the 30-day limit.
CREATE OR REPLACE FUNCTION public.enforce_broadcast_recipient_quota()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_account_id UUID;
  v_win RECORD;
  v_allowed INTEGER;
  v_used INTEGER;
  v_res public.broadcast_quota_reservations%ROWTYPE;
  v_rec_count INTEGER;
BEGIN
  SELECT b.account_id INTO v_account_id
  FROM public.broadcasts b
  WHERE b.id = NEW.broadcast_id;

  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'Broadcast not found' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('broadcast_quota:' || v_account_id::text));

  IF NOT public.is_subscription_active(v_account_id) THEN
    RAISE EXCEPTION 'Active subscription required for broadcasts (SUBSCRIPTION_INACTIVE)'
      USING ERRCODE = '42501', DETAIL = 'SUBSCRIPTION_INACTIVE';
  END IF;

  SELECT * INTO v_win FROM public.current_billing_window(v_account_id);
  v_allowed := COALESCE((public.get_account_entitlements(v_account_id) ->> 'max_monthly_broadcast_recipients')::integer, 5000);

  SELECT * INTO v_res
  FROM public.broadcast_quota_reservations
  WHERE broadcast_id = NEW.broadcast_id
  FOR UPDATE;

  IF NOT FOUND OR v_res.status = 'released' THEN
    SELECT COALESCE(SUM(reserved_slots), 0)::integer INTO v_used
    FROM public.broadcast_quota_reservations
    WHERE account_id = v_account_id
      AND period_start = v_win.period_start
      AND status = 'reserved';

    IF (v_used + 1) > v_allowed THEN
      RAISE EXCEPTION 'Monthly broadcast recipient limit exceeded (% / %)', v_used, v_allowed
        USING ERRCODE = 'P0001', DETAIL = 'BROADCAST_QUOTA_EXCEEDED';
    END IF;

    INSERT INTO public.broadcast_quota_reservations (
      account_id, broadcast_id, period_start, period_end, reserved_slots, status
    ) VALUES (
      v_account_id, NEW.broadcast_id, v_win.period_start, v_win.period_end, 1, 'reserved'
    )
    ON CONFLICT (broadcast_id) DO UPDATE
    SET reserved_slots = 1,
        period_start = EXCLUDED.period_start,
        period_end = EXCLUDED.period_end,
        status = 'reserved';
  ELSE
    SELECT count(*)::integer INTO v_rec_count
    FROM public.broadcast_recipients
    WHERE broadcast_id = NEW.broadcast_id;

    IF (v_rec_count + 1) > v_res.reserved_slots THEN
      SELECT COALESCE(SUM(reserved_slots), 0)::integer INTO v_used
      FROM public.broadcast_quota_reservations
      WHERE account_id = v_account_id
        AND period_start = v_win.period_start
        AND status = 'reserved';

      IF (v_used + 1) > v_allowed THEN
        RAISE EXCEPTION 'Monthly broadcast recipient limit exceeded (% / %)', v_used, v_allowed
          USING ERRCODE = 'P0001', DETAIL = 'BROADCAST_QUOTA_EXCEEDED';
      END IF;

      UPDATE public.broadcast_quota_reservations
      SET reserved_slots = v_rec_count + 1
      WHERE id = v_res.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_broadcast_recipient_quota() OWNER TO postgres;

DROP TRIGGER IF EXISTS enforce_broadcast_recipient_quota ON public.broadcast_recipients;
CREATE TRIGGER enforce_broadcast_recipient_quota
  BEFORE INSERT ON public.broadcast_recipients
  FOR EACH ROW EXECUTE FUNCTION public.enforce_broadcast_recipient_quota();
