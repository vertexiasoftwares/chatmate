-- ============================================================
-- 087_messaging_consent_and_optouts.sql
-- Tenant-scoped WhatsApp marketing consent, durable opt-out
-- suppression records, and consent audit logs
-- ============================================================

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS marketing_consent_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (marketing_consent_status IN ('unknown', 'opted_in', 'opted_out')),
  ADD COLUMN IF NOT EXISTS marketing_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marketing_consent_source TEXT,
  ADD COLUMN IF NOT EXISTS marketing_opt_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marketing_opt_out_source TEXT;

CREATE TABLE IF NOT EXISTS public.whatsapp_opt_outs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  phone_normalized TEXT NOT NULL,
  wa_user_id TEXT,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'inbound_webhook',
  opted_out_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, phone_normalized)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_opt_outs_account_wa_user
  ON public.whatsapp_opt_outs(account_id, wa_user_id)
  WHERE wa_user_id IS NOT NULL;

ALTER TABLE public.whatsapp_opt_outs ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.whatsapp_opt_outs;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.whatsapp_opt_outs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.whatsapp_opt_outs FROM anon, authenticated;
GRANT SELECT ON public.whatsapp_opt_outs TO authenticated;

DROP POLICY IF EXISTS whatsapp_opt_outs_select ON public.whatsapp_opt_outs;
CREATE POLICY whatsapp_opt_outs_select
  ON public.whatsapp_opt_outs
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id));

CREATE TABLE IF NOT EXISTS public.consent_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  phone_normalized TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN ('opted_in', 'opted_out', 'resubscribed')),
  source TEXT NOT NULL,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consent_audit_logs_account
  ON public.consent_audit_logs(account_id, created_at DESC);

ALTER TABLE public.consent_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.consent_audit_logs FROM anon, authenticated;
GRANT SELECT ON public.consent_audit_logs TO authenticated;

DROP POLICY IF EXISTS consent_audit_logs_select ON public.consent_audit_logs;
CREATE POLICY consent_audit_logs_select
  ON public.consent_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id));

-- Durable opt-out recorder (works even when no contact exists or workspace is inactive/at quota)
CREATE OR REPLACE FUNCTION public.record_whatsapp_opt_out(
  p_account_id UUID,
  p_phone TEXT,
  p_wa_user_id TEXT DEFAULT NULL,
  p_keyword TEXT DEFAULT 'STOP',
  p_source TEXT DEFAULT 'inbound_webhook'
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm TEXT := regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
  v_contact_id UUID;
  v_opt_out_id UUID;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT c.id INTO v_contact_id
  FROM public.contacts c
  WHERE c.account_id = p_account_id
    AND (
      (v_norm <> '' AND regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') = v_norm)
      OR (p_wa_user_id IS NOT NULL AND c.wa_user_id = p_wa_user_id)
    )
  LIMIT 1;

  IF v_norm <> '' THEN
    INSERT INTO public.whatsapp_opt_outs (
      account_id, phone_normalized, wa_user_id, contact_id, keyword, source, opted_out_at
    ) VALUES (
      p_account_id, v_norm, p_wa_user_id, v_contact_id, p_keyword, p_source, v_now
    )
    ON CONFLICT (account_id, phone_normalized) DO UPDATE
    SET wa_user_id = COALESCE(EXCLUDED.wa_user_id, public.whatsapp_opt_outs.wa_user_id),
        contact_id = COALESCE(EXCLUDED.contact_id, public.whatsapp_opt_outs.contact_id),
        keyword = EXCLUDED.keyword,
        source = EXCLUDED.source,
        opted_out_at = v_now
    RETURNING id INTO v_opt_out_id;
  END IF;

  IF v_contact_id IS NOT NULL THEN
    UPDATE public.contacts
    SET marketing_consent_status = 'opted_out',
        marketing_opt_out_at = v_now,
        marketing_opt_out_source = p_source
    WHERE id = v_contact_id;
  END IF;

  INSERT INTO public.consent_audit_logs (
    account_id, contact_id, phone_normalized, event_type, source, metadata
  ) VALUES (
    p_account_id,
    v_contact_id,
    NULLIF(v_norm, ''),
    'opted_out',
    p_source,
    jsonb_build_object('keyword', p_keyword, 'wa_user_id', p_wa_user_id)
  );

  RETURN v_opt_out_id;
END;
$$;

ALTER FUNCTION public.record_whatsapp_opt_out(UUID, TEXT, TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_whatsapp_opt_out(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_whatsapp_opt_out(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- Authorized re-subscription / consent recording
CREATE OR REPLACE FUNCTION public.record_contact_marketing_consent(
  p_account_id UUID,
  p_contact_id UUID,
  p_status TEXT,
  p_source TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_phone TEXT;
  v_norm TEXT;
  v_prev TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF p_status NOT IN ('opted_in', 'opted_out') THEN
    RAISE EXCEPTION 'Invalid consent status' USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NOT NULL AND NOT public.is_active_account_member(p_account_id, 'agent') THEN
    RAISE EXCEPTION 'Active workspace agent role required' USING ERRCODE = '42501';
  END IF;

  SELECT phone, marketing_consent_status INTO v_phone, v_prev
  FROM public.contacts
  WHERE id = p_contact_id AND account_id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contact not found' USING ERRCODE = '22023';
  END IF;

  v_norm := regexp_replace(COALESCE(v_phone, ''), '[^0-9]', '', 'g');

  IF p_status = 'opted_in' THEN
    UPDATE public.contacts
    SET marketing_consent_status = 'opted_in',
        marketing_consent_at = v_now,
        marketing_consent_source = p_source
    WHERE id = p_contact_id;

    IF v_norm <> '' THEN
      DELETE FROM public.whatsapp_opt_outs
      WHERE account_id = p_account_id AND phone_normalized = v_norm;
    END IF;

    INSERT INTO public.consent_audit_logs (
      account_id, contact_id, phone_normalized, event_type, source, actor_user_id
    ) VALUES (
      p_account_id,
      p_contact_id,
      NULLIF(v_norm, ''),
      CASE WHEN v_prev = 'opted_out' THEN 'resubscribed' ELSE 'opted_in' END,
      p_source,
      v_uid
    );
  ELSE
    PERFORM public.record_whatsapp_opt_out(p_account_id, v_phone, NULL, 'MANUAL_OPT_OUT', p_source);
  END IF;
END;
$$;

ALTER FUNCTION public.record_contact_marketing_consent(UUID, UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_contact_marketing_consent(UUID, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_contact_marketing_consent(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;
