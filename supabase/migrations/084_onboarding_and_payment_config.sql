-- ============================================================
-- 084_onboarding_and_payment_config.sql
-- Business name/phone on signup, configurable payment receiving
-- accounts, and payment proof path ownership enforcement
-- ============================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS business_phone TEXT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name TEXT;
  v_business_name TEXT;
  v_business_phone TEXT;
  v_account_id UUID;
BEGIN
  v_full_name := COALESCE(NEW.raw_user_meta_data->>'full_name', '');
  v_business_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'business_name', '')), '');
  v_business_phone := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'business_phone', '')), '');

  INSERT INTO public.accounts (name, owner_user_id, business_phone)
  VALUES (
    COALESCE(v_business_name, NULLIF(trim(v_full_name), ''), NEW.email, 'My account'),
    NEW.id,
    v_business_phone
  )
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

-- Configurable manual payment receiving accounts (no hardcoded real credentials)
CREATE TABLE IF NOT EXISTS public.payment_receiving_accounts (
  method public.payment_method_enum PRIMARY KEY,
  label TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  account_title TEXT,
  account_number TEXT,
  iban TEXT,
  bank_name TEXT,
  instructions TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payment_receiving_accounts ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.payment_receiving_accounts;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.payment_receiving_accounts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.payment_receiving_accounts FROM anon, authenticated;
GRANT SELECT ON public.payment_receiving_accounts TO authenticated;

DROP POLICY IF EXISTS payment_receiving_accounts_select ON public.payment_receiving_accounts;
CREATE POLICY payment_receiving_accounts_select
  ON public.payment_receiving_accounts
  FOR SELECT
  TO authenticated
  USING (TRUE);

INSERT INTO public.payment_receiving_accounts (method, label, is_enabled)
VALUES
  ('bank_transfer', 'Bank Transfer', FALSE),
  ('jazzcash', 'JazzCash', FALSE),
  ('easypaisa', 'Easypaisa', FALSE)
ON CONFLICT (method) DO NOTHING;

-- Enforce tenant-scoped proof_storage_path on payment_submissions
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

  IF NEW.proof_storage_path IS NOT NULL AND length(trim(NEW.proof_storage_path)) > 0 THEN
    IF NEW.proof_storage_path NOT LIKE ('account-' || NEW.account_id::text || '/%') THEN
      RAISE EXCEPTION 'Invalid payment proof storage path for this workspace'
        USING ERRCODE = '42501';
    END IF;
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
