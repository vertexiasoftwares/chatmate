-- 096_rbac_whatsapp_config_protection.sql
-- Prevent non-privileged client/PostgREST SELECTs from reading WhatsApp secrets
-- (access_token, verify_token) while still allowing workspace members to view
-- non-secret connection status columns. Server-side service_role retains full access.

REVOKE SELECT ON public.whatsapp_config FROM anon, authenticated;

GRANT SELECT (
  id,
  account_id,
  user_id,
  phone_number_id,
  waba_id,
  status,
  connected_at,
  registered_at,
  subscribed_apps_at,
  last_registration_error,
  mirror_inbound_media,
  created_at,
  updated_at
) ON public.whatsapp_config TO authenticated;
