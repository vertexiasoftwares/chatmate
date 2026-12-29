-- ============================================================
-- 075_subscription_plans.sql — Configurable SaaS plans & seeds
-- ============================================================

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  monthly_price_pkr INTEGER NOT NULL CHECK (monthly_price_pkr >= 0),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  assisted_setup_fee_pkr INTEGER NOT NULL DEFAULT 3000 CHECK (assisted_setup_fee_pkr >= 0),
  max_whatsapp_numbers INTEGER NOT NULL DEFAULT 1 CHECK (max_whatsapp_numbers > 0),
  max_team_members INTEGER NOT NULL CHECK (max_team_members > 0),
  max_contacts INTEGER NOT NULL CHECK (max_contacts > 0),
  max_monthly_broadcast_recipients INTEGER NOT NULL CHECK (max_monthly_broadcast_recipients >= 0),
  media_allowance_bytes BIGINT NOT NULL CHECK (media_allowance_bytes >= 0),
  feature_shared_inbox BOOLEAN NOT NULL DEFAULT TRUE,
  feature_sales_pipelines BOOLEAN NOT NULL DEFAULT TRUE,
  feature_basic_automations BOOLEAN NOT NULL DEFAULT TRUE,
  feature_advanced_flows BOOLEAN NOT NULL DEFAULT FALSE,
  feature_ai_assistant BOOLEAN NOT NULL DEFAULT FALSE,
  feature_developer_api BOOLEAN NOT NULL DEFAULT TRUE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.subscription_plans;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.subscription_plans
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.subscription_plans FROM anon, authenticated;
GRANT SELECT ON public.subscription_plans TO authenticated;

DROP POLICY IF EXISTS subscription_plans_select ON public.subscription_plans;
CREATE POLICY subscription_plans_select
  ON public.subscription_plans
  FOR SELECT
  TO authenticated
  USING (TRUE);

INSERT INTO public.subscription_plans (
  id,
  name,
  description,
  monthly_price_pkr,
  duration_days,
  assisted_setup_fee_pkr,
  max_whatsapp_numbers,
  max_team_members,
  max_contacts,
  max_monthly_broadcast_recipients,
  media_allowance_bytes,
  feature_shared_inbox,
  feature_sales_pipelines,
  feature_basic_automations,
  feature_advanced_flows,
  feature_ai_assistant,
  feature_developer_api,
  is_available,
  sort_order
) VALUES
  (
    'starter',
    'Starter',
    'Core WhatsApp CRM for small teams: shared inbox, pipelines, basic automations, and Developer API.',
    4999,
    30,
    3000,
    1,
    2,
    2500,
    5000,
    1073741824, -- 1 GB
    TRUE,
    TRUE,
    TRUE,
    FALSE,
    FALSE,
    TRUE,
    TRUE,
    1
  ),
  (
    'business',
    'Business',
    'Full-featured WhatsApp CRM with advanced visual flows, BYOK AI assistant, and expanded capacity.',
    9999,
    30,
    3000,
    1,
    5,
    10000,
    20000,
    5368709120, -- 5 GB
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    2
  )
ON CONFLICT (id) DO NOTHING;
