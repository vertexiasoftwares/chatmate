-- ============================================================
-- 078_subscription_lifecycle_rpcs.sql
-- Transactional payment approval, rejection, activation,
-- renewal, suspension, reactivation, and plan assignment
-- ============================================================

CREATE OR REPLACE FUNCTION public.plan_entitlements_snapshot(
  p_plan public.subscription_plans
) RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'plan_id', p_plan.id,
    'name', p_plan.name,
    'monthly_price_pkr', p_plan.monthly_price_pkr,
    'duration_days', p_plan.duration_days,
    'assisted_setup_fee_pkr', p_plan.assisted_setup_fee_pkr,
    'max_whatsapp_numbers', p_plan.max_whatsapp_numbers,
    'max_team_members', p_plan.max_team_members,
    'max_contacts', p_plan.max_contacts,
    'max_monthly_broadcast_recipients', p_plan.max_monthly_broadcast_recipients,
    'media_allowance_bytes', p_plan.media_allowance_bytes,
    'feature_shared_inbox', p_plan.feature_shared_inbox,
    'feature_sales_pipelines', p_plan.feature_sales_pipelines,
    'feature_basic_automations', p_plan.feature_basic_automations,
    'feature_advanced_flows', p_plan.feature_advanced_flows,
    'feature_ai_assistant', p_plan.feature_ai_assistant,
    'feature_developer_api', p_plan.feature_developer_api
  );
$$;

ALTER FUNCTION public.plan_entitlements_snapshot(public.subscription_plans) OWNER TO postgres;

-- Authoritative server-time status check
CREATE OR REPLACE FUNCTION public.effective_subscription_status(
  p_account_id UUID
) RETURNS public.subscription_status_enum
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN s.status = 'active' AND s.expires_at IS NOT NULL AND s.expires_at <= NOW()
      THEN 'expired'::public.subscription_status_enum
    ELSE s.status
  END
  FROM public.account_subscriptions s
  WHERE s.account_id = p_account_id;
$$;

ALTER FUNCTION public.effective_subscription_status(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.effective_subscription_status(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.effective_subscription_status(UUID) TO authenticated, service_role;

-- Internal helper: require platform admin
CREATE OR REPLACE FUNCTION public.assert_platform_admin()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_platform_admin(v_uid) THEN
    RAISE EXCEPTION 'Platform administrator privileges required'
      USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$$;

ALTER FUNCTION public.assert_platform_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assert_platform_admin() FROM PUBLIC;

-- ============================================================
-- 1. admin_approve_payment(p_payment_id)
-- ============================================================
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

  -- Renewal before expiration extends remaining period; otherwise start fresh.
  IF v_sub.status = 'active' AND v_sub.expires_at IS NOT NULL AND v_sub.expires_at > v_now THEN
    v_new_start := COALESCE(v_sub.starts_at, v_now);
    v_new_end := v_sub.expires_at + make_interval(days => v_plan.duration_days);
    v_event := 'subscription_extended';
  ELSE
    v_new_start := v_now;
    v_new_end := v_now + make_interval(days => v_plan.duration_days);
    v_event := 'subscription_activated';
  END IF;

  v_snapshot := public.plan_entitlements_snapshot(v_plan);

  UPDATE public.payment_submissions
  SET status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = v_now
  WHERE id = v_pay.id;

  UPDATE public.account_subscriptions
  SET plan_id = v_pay.plan_id,
      status = 'active',
      starts_at = v_new_start,
      expires_at = v_new_end,
      activated_at = COALESCE(activated_at, v_now),
      suspended_at = NULL,
      suspension_reason = NULL,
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
    (v_admin_id, v_pay.account_id, v_event, v_pay.id, jsonb_build_object('plan_id', v_pay.plan_id, 'starts_at', v_new_start, 'expires_at', v_new_end));

  RETURN v_sub;
END;
$$;

ALTER FUNCTION public.admin_approve_payment(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_approve_payment(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_approve_payment(UUID) TO authenticated;

-- ============================================================
-- 2. admin_reject_payment(p_payment_id, p_reason)
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_reject_payment(
  p_payment_id UUID,
  p_reason TEXT
) RETURNS public.payment_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id UUID;
  v_pay public.payment_submissions%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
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

  UPDATE public.payment_submissions
  SET status = 'rejected',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      rejection_reason = NULLIF(trim(COALESCE(p_reason, '')), '')
  WHERE id = v_pay.id
  RETURNING * INTO v_pay;

  INSERT INTO public.admin_audit_logs (admin_user_id, account_id, action, payment_submission_id, metadata)
  VALUES (v_admin_id, v_pay.account_id, 'payment_rejected', v_pay.id, jsonb_build_object('reason', v_pay.rejection_reason));

  RETURN v_pay;
END;
$$;

ALTER FUNCTION public.admin_reject_payment(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_reject_payment(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reject_payment(UUID, TEXT) TO authenticated;

-- ============================================================
-- 3. admin_suspend_subscription(p_account_id, p_reason)
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_suspend_subscription(
  p_account_id UUID,
  p_reason TEXT
) RETURNS public.account_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id UUID;
  v_sub public.account_subscriptions%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  v_admin_id := public.assert_platform_admin();

  SELECT * INTO v_sub
  FROM public.account_subscriptions
  WHERE account_id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account subscription not found' USING ERRCODE = '22023';
  END IF;

  UPDATE public.account_subscriptions
  SET status = 'suspended',
      suspended_at = v_now,
      suspension_reason = NULLIF(trim(COALESCE(p_reason, '')), '')
  WHERE account_id = p_account_id
  RETURNING * INTO v_sub;

  INSERT INTO public.account_subscription_history (
    account_id, plan_id, status, starts_at, expires_at, activated_at,
    price_snapshot_pkr, entitlements_snapshot, event_type
  ) VALUES (
    v_sub.account_id, v_sub.plan_id, v_sub.status, v_sub.starts_at, v_sub.expires_at,
    v_sub.activated_at, v_sub.price_snapshot_pkr, v_sub.entitlements_snapshot, 'subscription_suspended'
  );

  INSERT INTO public.admin_audit_logs (admin_user_id, account_id, action, metadata)
  VALUES (v_admin_id, p_account_id, 'subscription_suspended', jsonb_build_object('reason', v_sub.suspension_reason));

  RETURN v_sub;
END;
$$;

ALTER FUNCTION public.admin_suspend_subscription(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_suspend_subscription(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_suspend_subscription(UUID, TEXT) TO authenticated;

-- ============================================================
-- 4. admin_reactivate_subscription(p_account_id)
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_reactivate_subscription(
  p_account_id UUID
) RETURNS public.account_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id UUID;
  v_sub public.account_subscriptions%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_target_status public.subscription_status_enum;
BEGIN
  v_admin_id := public.assert_platform_admin();

  SELECT * INTO v_sub
  FROM public.account_subscriptions
  WHERE account_id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account subscription not found' USING ERRCODE = '22023';
  END IF;

  IF v_sub.expires_at IS NOT NULL AND v_sub.expires_at > v_now THEN
    v_target_status := 'active';
  ELSIF v_sub.expires_at IS NOT NULL THEN
    v_target_status := 'expired';
  ELSE
    v_target_status := 'pending_payment';
  END IF;

  UPDATE public.account_subscriptions
  SET status = v_target_status,
      suspended_at = NULL,
      suspension_reason = NULL
  WHERE account_id = p_account_id
  RETURNING * INTO v_sub;

  INSERT INTO public.account_subscription_history (
    account_id, plan_id, status, starts_at, expires_at, activated_at,
    price_snapshot_pkr, entitlements_snapshot, event_type
  ) VALUES (
    v_sub.account_id, v_sub.plan_id, v_sub.status, v_sub.starts_at, v_sub.expires_at,
    v_sub.activated_at, v_sub.price_snapshot_pkr, v_sub.entitlements_snapshot, 'subscription_reactivated'
  );

  INSERT INTO public.admin_audit_logs (admin_user_id, account_id, action, metadata)
  VALUES (v_admin_id, p_account_id, 'subscription_reactivated', jsonb_build_object('restored_status', v_target_status));

  RETURN v_sub;
END;
$$;

ALTER FUNCTION public.admin_reactivate_subscription(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_reactivate_subscription(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reactivate_subscription(UUID) TO authenticated;

-- ============================================================
-- 5. admin_assign_plan(p_account_id, p_plan_id, p_duration_days)
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_assign_plan(
  p_account_id UUID,
  p_plan_id TEXT,
  p_duration_days INTEGER DEFAULT NULL
) RETURNS public.account_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id UUID;
  v_plan public.subscription_plans%ROWTYPE;
  v_sub public.account_subscriptions%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_snapshot JSONB;
  v_new_start TIMESTAMPTZ;
  v_new_end TIMESTAMPTZ;
  v_new_status public.subscription_status_enum;
BEGIN
  v_admin_id := public.assert_platform_admin();

  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = p_plan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan not found' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.account_subscriptions (account_id, status)
  VALUES (p_account_id, 'pending_payment')
  ON CONFLICT (account_id) DO NOTHING;

  SELECT * INTO v_sub
  FROM public.account_subscriptions
  WHERE account_id = p_account_id
  FOR UPDATE;

  v_snapshot := public.plan_entitlements_snapshot(v_plan);
  v_new_start := v_sub.starts_at;
  v_new_end := v_sub.expires_at;
  v_new_status := v_sub.status;

  IF p_duration_days IS NOT NULL AND p_duration_days > 0 THEN
    IF v_sub.status = 'active' AND v_sub.expires_at IS NOT NULL AND v_sub.expires_at > v_now THEN
      v_new_start := COALESCE(v_sub.starts_at, v_now);
      v_new_end := v_sub.expires_at + make_interval(days => p_duration_days);
    ELSE
      v_new_start := v_now;
      v_new_end := v_now + make_interval(days => p_duration_days);
    END IF;
    v_new_status := 'active';
  END IF;

  UPDATE public.account_subscriptions
  SET plan_id = p_plan_id,
      status = v_new_status,
      starts_at = v_new_start,
      expires_at = v_new_end,
      activated_at = CASE WHEN v_new_status = 'active' THEN COALESCE(activated_at, v_now) ELSE activated_at END,
      price_snapshot_pkr = v_plan.monthly_price_pkr,
      entitlements_snapshot = v_snapshot
  WHERE account_id = p_account_id
  RETURNING * INTO v_sub;

  INSERT INTO public.account_subscription_history (
    account_id, plan_id, status, starts_at, expires_at, activated_at,
    price_snapshot_pkr, entitlements_snapshot, event_type
  ) VALUES (
    v_sub.account_id, v_sub.plan_id, v_sub.status, v_sub.starts_at, v_sub.expires_at,
    v_sub.activated_at, v_sub.price_snapshot_pkr, v_sub.entitlements_snapshot, 'plan_changed'
  );

  INSERT INTO public.admin_audit_logs (admin_user_id, account_id, action, metadata)
  VALUES (v_admin_id, p_account_id, 'plan_changed', jsonb_build_object('plan_id', p_plan_id, 'duration_days', p_duration_days));

  RETURN v_sub;
END;
$$;

ALTER FUNCTION public.admin_assign_plan(UUID, TEXT, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_assign_plan(UUID, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_plan(UUID, TEXT, INTEGER) TO authenticated;
