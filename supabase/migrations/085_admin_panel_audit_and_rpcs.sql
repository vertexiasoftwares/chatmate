-- ============================================================
-- 085_admin_panel_audit_and_rpcs.sql
-- Expand admin_audit_logs actions and add documented reason
-- enforcement to admin_assign_plan
-- ============================================================

ALTER TABLE public.admin_audit_logs
  DROP CONSTRAINT IF EXISTS admin_audit_logs_action_check;

ALTER TABLE public.admin_audit_logs
  ADD CONSTRAINT admin_audit_logs_action_check CHECK (
    action IN (
      'payment_approved',
      'payment_rejected',
      'subscription_activated',
      'subscription_extended',
      'plan_changed',
      'subscription_suspended',
      'subscription_reactivated',
      'plan_updated',
      'payment_method_updated',
      'manual_extension_granted'
    )
  );

DROP FUNCTION IF EXISTS public.admin_assign_plan(UUID, TEXT, INTEGER);

CREATE OR REPLACE FUNCTION public.admin_assign_plan(
  p_account_id UUID,
  p_plan_id TEXT,
  p_duration_days INTEGER DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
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
  v_clean_reason TEXT := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_action TEXT := 'plan_changed';
BEGIN
  v_admin_id := public.assert_platform_admin();

  IF p_duration_days IS NOT NULL AND p_duration_days > 0 AND v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'A documented reason is required for manual extensions or complimentary activations'
      USING ERRCODE = '22023';
  END IF;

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
    IF v_sub.expires_at IS NOT NULL AND v_sub.expires_at > v_now AND v_sub.status IN ('active', 'suspended') THEN
      v_new_start := COALESCE(v_sub.starts_at, v_now);
      v_new_end := v_sub.expires_at + make_interval(days => p_duration_days);
    ELSE
      v_new_start := v_now;
      v_new_end := v_now + make_interval(days => p_duration_days);
    END IF;
    -- Preserve explicit suspension if suspended
    IF v_sub.status <> 'suspended' THEN
      v_new_status := 'active';
    END IF;
    v_action := 'manual_extension_granted';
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
    v_sub.activated_at, v_sub.price_snapshot_pkr, v_sub.entitlements_snapshot, v_action
  );

  INSERT INTO public.admin_audit_logs (admin_user_id, account_id, action, metadata)
  VALUES (
    v_admin_id,
    p_account_id,
    v_action,
    jsonb_build_object('plan_id', p_plan_id, 'duration_days', p_duration_days, 'reason', v_clean_reason)
  );

  RETURN v_sub;
END;
$$;

ALTER FUNCTION public.admin_assign_plan(UUID, TEXT, INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_assign_plan(UUID, TEXT, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_plan(UUID, TEXT, INTEGER, TEXT) TO authenticated;
