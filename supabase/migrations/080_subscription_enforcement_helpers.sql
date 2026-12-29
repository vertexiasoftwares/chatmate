-- ============================================================
-- 080_subscription_enforcement_helpers.sql
-- Server-authoritative subscription checks, entitlements, and
-- suspension-preserving payment approval/plan assignment
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_subscription_active(
  p_account_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.account_subscriptions s
    WHERE s.account_id = p_account_id
      AND s.status = 'active'
      AND (s.expires_at IS NULL OR s.expires_at > NOW())
  );
$$;

ALTER FUNCTION public.is_subscription_active(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_subscription_active(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_subscription_active(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_account_entitlements(
  p_account_id UUID
) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    s.entitlements_snapshot,
    CASE
      WHEN p.id IS NOT NULL THEN public.plan_entitlements_snapshot(p)
      ELSE '{}'::jsonb
    END
  )
  FROM public.account_subscriptions s
  LEFT JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE s.account_id = p_account_id;
$$;

ALTER FUNCTION public.get_account_entitlements(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_account_entitlements(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_account_entitlements(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_account_feature(
  p_account_id UUID,
  p_feature_key TEXT
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_subscription_active(p_account_id)
    AND COALESCE((public.get_account_entitlements(p_account_id) ->> p_feature_key)::boolean, FALSE);
$$;

ALTER FUNCTION public.has_account_feature(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_account_feature(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_account_feature(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_account_member(
  target_account_id UUID,
  min_role public.account_role_enum DEFAULT 'viewer'
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_account_member(target_account_id, min_role)
    AND public.is_subscription_active(target_account_id);
$$;

ALTER FUNCTION public.is_active_account_member(UUID, public.account_role_enum) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_active_account_member(UUID, public.account_role_enum) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_account_member(UUID, public.account_role_enum) TO authenticated, service_role;

-- Ensure approving a renewal or assigning a plan cannot unintentionally
-- override an explicit platform administrator suspension.
CREATE OR REPLACE FUNCTION public.admin_approve_payment(
  p_payment_id UUID
) RETURNS public.account_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id UUID;
  v_pay public.payment_submissions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_sub public.account_subscriptions%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_new_start TIMESTAMPTZ;
  v_new_end TIMESTAMPTZ;
  v_snapshot JSONB;
  v_event TEXT;
  v_next_status public.subscription_status_enum;
BEGIN
  v_admin_id := public.assert_platform_admin();

  SELECT * INTO v_pay
  FROM public.payment_submissions
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment submission not found' USING ERRCODE = '22023';
  END IF;

  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Payment submission already processed (status: %)', v_pay.status
      USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = v_pay.plan_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan not found' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.account_subscriptions (account_id, status)
  VALUES (v_pay.account_id, 'pending_payment')
  ON CONFLICT (account_id) DO NOTHING;

  SELECT * INTO v_sub
  FROM public.account_subscriptions
  WHERE account_id = v_pay.account_id
  FOR UPDATE;

  IF v_sub.expires_at IS NOT NULL AND v_sub.expires_at > v_now AND v_sub.status IN ('active', 'suspended') THEN
    v_new_start := COALESCE(v_sub.starts_at, v_now);
    v_new_end := v_sub.expires_at + make_interval(days => v_plan.duration_days);
    v_event := 'subscription_extended';
  ELSE
    v_new_start := v_now;
    v_new_end := v_now + make_interval(days => v_plan.duration_days);
    v_event := 'subscription_activated';
  END IF;

  -- Preserve explicit platform administrator suspension until reactivated.
  IF v_sub.status = 'suspended' THEN
    v_next_status := 'suspended';
  ELSE
    v_next_status := 'active';
  END IF;

  v_snapshot := public.plan_entitlements_snapshot(v_plan);

  UPDATE public.payment_submissions
  SET status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = v_now
  WHERE id = v_pay.id;

  UPDATE public.account_subscriptions
  SET plan_id = v_pay.plan_id,
      status = v_next_status,
      starts_at = v_new_start,
      expires_at = v_new_end,
      activated_at = COALESCE(activated_at, v_now),
      assisted_setup_included = (assisted_setup_included OR v_pay.assisted_setup_fee_pkr > 0),
      price_snapshot_pkr = v_pay.plan_price_snapshot_pkr,
      entitlements_snapshot = v_snapshot
  WHERE account_id = v_pay.account_id
  RETURNING * INTO v_sub;

  INSERT INTO public.account_subscription_history (
    account_id, plan_id, status, starts_at, expires_at, activated_at,
    price_snapshot_pkr, entitlements_snapshot, payment_submission_id, event_type
  ) VALUES (
    v_sub.account_id, v_sub.plan_id, v_sub.status, v_sub.starts_at, v_sub.expires_at,
    v_sub.activated_at, v_sub.price_snapshot_pkr, v_sub.entitlements_snapshot,
    v_pay.id, v_event
  );

  INSERT INTO public.admin_audit_logs (admin_user_id, account_id, action, payment_submission_id, metadata)
  VALUES
    (v_admin_id, v_pay.account_id, 'payment_approved', v_pay.id, jsonb_build_object('amount_pkr', v_pay.amount_pkr, 'plan_id', v_pay.plan_id)),
    (v_admin_id, v_pay.account_id, v_event, v_pay.id, jsonb_build_object('plan_id', v_pay.plan_id, 'starts_at', v_new_start, 'expires_at', v_new_end, 'status_preserved', v_next_status));

  RETURN v_sub;
END;
$$;

ALTER FUNCTION public.admin_approve_payment(UUID) OWNER TO postgres;
