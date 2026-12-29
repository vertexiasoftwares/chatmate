-- ============================================================
-- 077_account_subscriptions_and_payments.sql
-- Workspace subscription lifecycle, history, and manual payments
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_status_enum') THEN
    CREATE TYPE public.subscription_status_enum AS ENUM (
      'pending_payment',
      'active',
      'expired',
      'suspended'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_method_enum') THEN
    CREATE TYPE public.payment_method_enum AS ENUM (
      'bank_transfer',
      'jazzcash',
      'easypaisa'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_submission_status_enum') THEN
    CREATE TYPE public.payment_submission_status_enum AS ENUM (
      'pending',
      'approved',
      'rejected'
    );
  END IF;
END $$;

-- ============================================================
-- ACCOUNT_SUBSCRIPTIONS (1:1 per workspace)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.account_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES public.accounts(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status public.subscription_status_enum NOT NULL DEFAULT 'pending_payment',
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  activated_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  suspension_reason TEXT,
  assisted_setup_included BOOLEAN NOT NULL DEFAULT FALSE,
  price_snapshot_pkr INTEGER,
  entitlements_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_subscriptions_status_expires
  ON public.account_subscriptions(status, expires_at);

ALTER TABLE public.account_subscriptions ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.account_subscriptions;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.account_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Read-only for workspace members and platform admins; all mutations via privileged RPCs.
REVOKE ALL ON public.account_subscriptions FROM anon, authenticated;
GRANT SELECT ON public.account_subscriptions TO authenticated;

DROP POLICY IF EXISTS account_subscriptions_select ON public.account_subscriptions;
CREATE POLICY account_subscriptions_select
  ON public.account_subscriptions
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id) OR public.is_platform_admin(auth.uid()));

-- ============================================================
-- ACCOUNT_SUBSCRIPTION_HISTORY (append-only audit of periods)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.account_subscription_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status public.subscription_status_enum NOT NULL,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  activated_at TIMESTAMPTZ,
  price_snapshot_pkr INTEGER,
  entitlements_snapshot JSONB,
  payment_submission_id UUID,
  event_type TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_subscription_history_account
  ON public.account_subscription_history(account_id, recorded_at DESC);

ALTER TABLE public.account_subscription_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.account_subscription_history FROM anon, authenticated;
GRANT SELECT ON public.account_subscription_history TO authenticated;

DROP POLICY IF EXISTS account_subscription_history_select ON public.account_subscription_history;
CREATE POLICY account_subscription_history_select
  ON public.account_subscription_history
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id, 'admin') OR public.is_platform_admin(auth.uid()));

-- Backfill pre-existing accounts as pending_payment (never auto-activate).
INSERT INTO public.account_subscriptions (account_id, status)
SELECT a.id, 'pending_payment'::public.subscription_status_enum
FROM public.accounts a
ON CONFLICT (account_id) DO NOTHING;

-- Update handle_new_user() so every new business registration defaults to pending_payment.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name TEXT;
  v_account_id UUID;
BEGIN
  v_full_name := COALESCE(NEW.raw_user_meta_data->>'full_name', '');

  INSERT INTO public.accounts (name, owner_user_id)
  VALUES (COALESCE(NULLIF(v_full_name, ''), NEW.email, 'My account'), NEW.id)
  RETURNING id INTO v_account_id;

  INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
  VALUES (NEW.id, v_full_name, NEW.email, v_account_id, 'owner');

  INSERT INTO public.account_subscriptions (account_id, status)
  VALUES (v_account_id, 'pending_payment'::public.subscription_status_enum);

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to bootstrap account/profile for user %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

-- ============================================================
-- PAYMENT_SUBMISSIONS (manual PKR payment verification records)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.payment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  submitted_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  plan_id TEXT NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  plan_price_snapshot_pkr INTEGER NOT NULL CHECK (plan_price_snapshot_pkr >= 0),
  assisted_setup_fee_pkr INTEGER NOT NULL DEFAULT 0 CHECK (assisted_setup_fee_pkr >= 0),
  amount_pkr INTEGER NOT NULL CHECK (amount_pkr > 0),
  currency TEXT NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  payment_method public.payment_method_enum NOT NULL,
  payment_reference TEXT NOT NULL CHECK (length(trim(payment_reference)) > 0),
  proof_storage_path TEXT,
  status public.payment_submission_status_enum NOT NULL DEFAULT 'pending',
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate non-rejected payment references per account
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_submissions_account_ref_unique
  ON public.payment_submissions(account_id, lower(trim(payment_reference)))
  WHERE status <> 'rejected';

CREATE INDEX IF NOT EXISTS idx_payment_submissions_status_submitted
  ON public.payment_submissions(status, submitted_at DESC);

ALTER TABLE public.payment_submissions ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.payment_submissions;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.payment_submissions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Enforce server-authoritative pricing snapshot & pending-only client inserts
CREATE OR REPLACE FUNCTION public.enforce_payment_submission_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plan public.subscription_plans%ROWTYPE;
BEGIN
  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = NEW.plan_id AND is_available = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected subscription plan is not available'
      USING ERRCODE = '22023';
  END IF;

  NEW.currency := 'PKR';
  NEW.plan_price_snapshot_pkr := v_plan.monthly_price_pkr;
  IF NEW.assisted_setup_fee_pkr > 0 THEN
    NEW.assisted_setup_fee_pkr := v_plan.assisted_setup_fee_pkr;
  ELSE
    NEW.assisted_setup_fee_pkr := 0;
  END IF;
  NEW.amount_pkr := NEW.plan_price_snapshot_pkr + NEW.assisted_setup_fee_pkr;

  IF current_user = 'authenticated' THEN
    NEW.submitted_by_user_id := auth.uid();
    NEW.status := 'pending';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.rejection_reason := NULL;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_payment_submission_insert() OWNER TO postgres;

DROP TRIGGER IF EXISTS enforce_payment_submission_insert ON public.payment_submissions;
CREATE TRIGGER enforce_payment_submission_insert
  BEFORE INSERT ON public.payment_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_submission_insert();

REVOKE ALL ON public.payment_submissions FROM anon, authenticated;
GRANT SELECT, INSERT ON public.payment_submissions TO authenticated;

DROP POLICY IF EXISTS payment_submissions_select ON public.payment_submissions;
CREATE POLICY payment_submissions_select
  ON public.payment_submissions
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id, 'admin') OR public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS payment_submissions_insert ON public.payment_submissions;
CREATE POLICY payment_submissions_insert
  ON public.payment_submissions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_account_member(account_id, 'admin')
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND rejection_reason IS NULL
  );
