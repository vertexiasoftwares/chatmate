-- ============================================================
-- 081_rls_and_limit_enforcement.sql
-- Subscription-gated RLS, atomic contact limits, and atomic
-- team seat limits on invitations & redemption
-- ============================================================

-- 1. Gate operational CRM tables by subscription status + feature flags
--    - SELECT allowed for 'active' and 'expired' (preserves read/export
--      for expired accounts; blocks 'pending_payment' and 'suspended').
--    - INSERT/UPDATE/DELETE require active subscription (+ feature flag
--      for advanced flows and AI assistant).

-- Helper for SELECT on operational CRM tables
CREATE OR REPLACE FUNCTION public.can_read_account_crm(
  target_account_id UUID,
  min_role public.account_role_enum DEFAULT 'viewer'
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_account_member(target_account_id, min_role)
    AND public.effective_subscription_status(target_account_id) IN ('active', 'expired');
$$;

ALTER FUNCTION public.can_read_account_crm(UUID, public.account_role_enum) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_read_account_crm(UUID, public.account_role_enum) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_account_crm(UUID, public.account_role_enum) TO authenticated, service_role;

-- Contacts
DROP POLICY IF EXISTS contacts_select ON public.contacts;
CREATE POLICY contacts_select ON public.contacts FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS contacts_insert ON public.contacts;
CREATE POLICY contacts_insert ON public.contacts FOR INSERT
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS contacts_update ON public.contacts;
CREATE POLICY contacts_update ON public.contacts FOR UPDATE
  USING (public.is_active_account_member(account_id, 'agent'))
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS contacts_delete ON public.contacts;
CREATE POLICY contacts_delete ON public.contacts FOR DELETE
  USING (public.is_active_account_member(account_id, 'agent'));

-- Conversations
DROP POLICY IF EXISTS conversations_select ON public.conversations;
CREATE POLICY conversations_select ON public.conversations FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS conversations_insert ON public.conversations;
CREATE POLICY conversations_insert ON public.conversations FOR INSERT
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS conversations_update ON public.conversations;
CREATE POLICY conversations_update ON public.conversations FOR UPDATE
  USING (public.is_active_account_member(account_id, 'agent'))
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS conversations_delete ON public.conversations;
CREATE POLICY conversations_delete ON public.conversations FOR DELETE
  USING (public.is_active_account_member(account_id, 'agent'));

-- Messages (scoped via conversations.account_id)
DROP POLICY IF EXISTS messages_select ON public.messages;
CREATE POLICY messages_select ON public.messages FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND public.can_read_account_crm(c.account_id)
    )
  );

DROP POLICY IF EXISTS messages_modify ON public.messages;
CREATE POLICY messages_modify ON public.messages FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND public.is_active_account_member(c.account_id, 'agent')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND public.is_active_account_member(c.account_id, 'agent')
    )
  );

-- Pipelines & Deals
DROP POLICY IF EXISTS pipelines_select ON public.pipelines;
CREATE POLICY pipelines_select ON public.pipelines FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS pipelines_modify ON public.pipelines;
CREATE POLICY pipelines_modify ON public.pipelines FOR ALL
  USING (public.is_active_account_member(account_id, 'admin'))
  WITH CHECK (public.is_active_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS deals_select ON public.deals;
CREATE POLICY deals_select ON public.deals FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS deals_modify ON public.deals;
CREATE POLICY deals_modify ON public.deals FOR ALL
  USING (public.is_active_account_member(account_id, 'agent'))
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

-- Broadcasts & Recipients
DROP POLICY IF EXISTS broadcasts_select ON public.broadcasts;
CREATE POLICY broadcasts_select ON public.broadcasts FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS broadcasts_modify ON public.broadcasts;
CREATE POLICY broadcasts_modify ON public.broadcasts FOR ALL
  USING (public.is_active_account_member(account_id, 'agent'))
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS broadcast_recipients_select ON public.broadcast_recipients;
CREATE POLICY broadcast_recipients_select ON public.broadcast_recipients FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.broadcasts b
      WHERE b.id = broadcast_recipients.broadcast_id
        AND public.can_read_account_crm(b.account_id)
    )
  );

DROP POLICY IF EXISTS broadcast_recipients_modify ON public.broadcast_recipients;
CREATE POLICY broadcast_recipients_modify ON public.broadcast_recipients FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.broadcasts b
      WHERE b.id = broadcast_recipients.broadcast_id
        AND public.is_active_account_member(b.account_id, 'agent')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.broadcasts b
      WHERE b.id = broadcast_recipients.broadcast_id
        AND public.is_active_account_member(b.account_id, 'agent')
    )
  );

-- Automations (Starter+)
DROP POLICY IF EXISTS automations_select ON public.automations;
CREATE POLICY automations_select ON public.automations FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS automations_modify ON public.automations;
CREATE POLICY automations_modify ON public.automations FOR ALL
  USING (public.is_active_account_member(account_id, 'agent'))
  WITH CHECK (public.is_active_account_member(account_id, 'agent'));

-- Advanced Flows (Business only: feature_advanced_flows)
DROP POLICY IF EXISTS flows_select ON public.flows;
CREATE POLICY flows_select ON public.flows FOR SELECT
  USING (public.can_read_account_crm(account_id));

DROP POLICY IF EXISTS flows_modify ON public.flows;
CREATE POLICY flows_modify ON public.flows FOR ALL
  USING (public.is_active_account_member(account_id, 'agent') AND public.has_account_feature(account_id, 'feature_advanced_flows'))
  WITH CHECK (public.is_active_account_member(account_id, 'agent') AND public.has_account_feature(account_id, 'feature_advanced_flows'));

-- API Keys & Webhook Endpoints (Developer API)
DROP POLICY IF EXISTS api_keys_select ON public.api_keys;
CREATE POLICY api_keys_select ON public.api_keys FOR SELECT
  USING (public.can_read_account_crm(account_id, 'admin'));

DROP POLICY IF EXISTS api_keys_modify ON public.api_keys;
CREATE POLICY api_keys_modify ON public.api_keys FOR ALL
  USING (public.is_active_account_member(account_id, 'admin') AND public.has_account_feature(account_id, 'feature_developer_api'))
  WITH CHECK (public.is_active_account_member(account_id, 'admin') AND public.has_account_feature(account_id, 'feature_developer_api'));

-- ============================================================
-- 2. Atomic Contact Limit Enforcement (all insert paths)
-- ============================================================
CREATE OR REPLACE FUNCTION public.enforce_contact_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entitlements JSONB;
  v_max_contacts INTEGER;
  v_current_count INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('contact_limit:' || NEW.account_id::text));

  IF NOT public.is_subscription_active(NEW.account_id) THEN
    RAISE EXCEPTION 'Active subscription required to create contacts (SUBSCRIPTION_INACTIVE)'
      USING ERRCODE = '42501', DETAIL = 'SUBSCRIPTION_INACTIVE';
  END IF;

  v_entitlements := public.get_account_entitlements(NEW.account_id);
  v_max_contacts := COALESCE((v_entitlements ->> 'max_contacts')::integer, 2500);

  SELECT count(*) INTO v_current_count
  FROM public.contacts
  WHERE account_id = NEW.account_id;

  IF v_current_count >= v_max_contacts THEN
    RAISE EXCEPTION 'Contact limit reached (% / %)', v_current_count, v_max_contacts
      USING ERRCODE = 'P0001', DETAIL = 'CONTACT_LIMIT_REACHED';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_contact_limit() OWNER TO postgres;

DROP TRIGGER IF EXISTS enforce_contact_limit ON public.contacts;
CREATE TRIGGER enforce_contact_limit
  BEFORE INSERT ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_contact_limit();

-- ============================================================
-- 3. Atomic Team Seat Limit Enforcement (invitations + redeem)
-- ============================================================
CREATE OR REPLACE FUNCTION public.enforce_invitation_seat_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entitlements JSONB;
  v_max_seats INTEGER;
  v_member_count INTEGER;
  v_pending_invites INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('seat_limit:' || NEW.account_id::text));

  IF NOT public.is_subscription_active(NEW.account_id) THEN
    RAISE EXCEPTION 'Active subscription required to invite team members (SUBSCRIPTION_INACTIVE)'
      USING ERRCODE = '42501', DETAIL = 'SUBSCRIPTION_INACTIVE';
  END IF;

  v_entitlements := public.get_account_entitlements(NEW.account_id);
  v_max_seats := COALESCE((v_entitlements ->> 'max_team_members')::integer, 2);

  SELECT count(*) INTO v_member_count
  FROM public.profiles
  WHERE account_id = NEW.account_id;

  SELECT count(*) INTO v_pending_invites
  FROM public.account_invitations
  WHERE account_id = NEW.account_id
    AND accepted_at IS NULL
    AND expires_at > NOW();

  IF (v_member_count + v_pending_invites) >= v_max_seats THEN
    RAISE EXCEPTION 'Team seat limit reached (% members + % pending invites >= % allowed)',
      v_member_count, v_pending_invites, v_max_seats
      USING ERRCODE = 'P0001', DETAIL = 'SEAT_LIMIT_REACHED';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_invitation_seat_limit() OWNER TO postgres;

DROP TRIGGER IF EXISTS enforce_invitation_seat_limit ON public.account_invitations;
CREATE TRIGGER enforce_invitation_seat_limit
  BEFORE INSERT ON public.account_invitations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invitation_seat_limit();

-- Also enforce seat limit + active subscription inside redeem_invitation()
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
  v_max_seats INT;
  v_target_members INT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  -- Concurrency-safe seat & subscription check on target workspace
  PERFORM pg_advisory_xact_lock(hashtext('seat_limit:' || v_inv.account_id::text));

  IF NOT public.is_subscription_active(v_inv.account_id) THEN
    RAISE EXCEPTION 'Target workspace subscription is not active' USING ERRCODE = '42501';
  END IF;

  v_max_seats := COALESCE((public.get_account_entitlements(v_inv.account_id) ->> 'max_team_members')::int, 2);
  SELECT count(*) INTO v_target_members FROM profiles WHERE account_id = v_inv.account_id;
  IF v_target_members >= v_max_seats THEN
    RAISE EXCEPTION 'Team seat limit reached (% / %)', v_target_members, v_max_seats
      USING ERRCODE = '23505';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Personal account holds existing data and cannot be replaced'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
