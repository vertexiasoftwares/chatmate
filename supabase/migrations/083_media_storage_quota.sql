-- ============================================================
-- 083_media_storage_quota.sql
-- Tenant media storage accounting & Storage RLS enforcement
-- (Excludes payment-proofs and avatars from CRM media quota)
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_account_media_usage_bytes(
  p_account_id UUID
) RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    SUM(
      CASE
        WHEN (o.metadata ->> 'size') ~ '^[0-9]+$' THEN (o.metadata ->> 'size')::bigint
        ELSE 0
      END
    ),
    0
  )::bigint
  FROM storage.objects o
  WHERE o.bucket_id IN ('chat-media', 'flow-media')
    AND (storage.foldername(o.name))[1] = ('account-' || p_account_id::text);
$$;

ALTER FUNCTION public.get_account_media_usage_bytes(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_account_media_usage_bytes(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_account_media_usage_bytes(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_upload_account_media(
  p_account_id UUID,
  p_additional_bytes BIGINT DEFAULT 0
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_subscription_active(p_account_id)
    AND (
      public.get_account_media_usage_bytes(p_account_id) + GREATEST(0, COALESCE(p_additional_bytes, 0))
    ) <= COALESCE(
      (public.get_account_entitlements(p_account_id) ->> 'media_allowance_bytes')::bigint,
      1073741824
    );
$$;

ALTER FUNCTION public.can_upload_account_media(UUID, BIGINT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_upload_account_media(UUID, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_upload_account_media(UUID, BIGINT) TO authenticated, service_role;

-- Update Storage RLS for flow-media and chat-media to enforce
-- active subscription + media quota (+ feature_advanced_flows for flow-media)
DROP POLICY IF EXISTS "Members can upload flow media" ON storage.objects;
CREATE POLICY "Members can upload flow media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'flow-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.has_account_feature(p.account_id, 'feature_advanced_flows')
        AND public.can_upload_account_media(p.account_id, 0)
    )
  );

DROP POLICY IF EXISTS "Members can update flow media" ON storage.objects;
CREATE POLICY "Members can update flow media"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'flow-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.has_account_feature(p.account_id, 'feature_advanced_flows')
    )
  )
  WITH CHECK (
    bucket_id = 'flow-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.has_account_feature(p.account_id, 'feature_advanced_flows')
        AND public.can_upload_account_media(p.account_id, 0)
    )
  );

DROP POLICY IF EXISTS "Members can upload chat media" ON storage.objects;
CREATE POLICY "Members can upload chat media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'chat-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.can_upload_account_media(p.account_id, 0)
    )
  );

DROP POLICY IF EXISTS "Members can update chat media" ON storage.objects;
CREATE POLICY "Members can update chat media"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'chat-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.is_subscription_active(p.account_id)
    )
  )
  WITH CHECK (
    bucket_id = 'chat-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.can_upload_account_media(p.account_id, 0)
    )
  );
