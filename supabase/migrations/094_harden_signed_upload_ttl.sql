-- ============================================================
-- 094_harden_signed_upload_ttl.sql
-- Align reservation TTL with Supabase signed-upload JWT (2h)
-- and prevent early release while a signed URL is still valid
-- ============================================================

CREATE OR REPLACE FUNCTION public.reserve_media_upload(
  p_account_id UUID,
  p_bucket_id TEXT,
  p_object_path TEXT,
  p_requested_bytes BIGINT,
  p_user_id UUID DEFAULT NULL
) RETURNS public.media_upload_reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_allowance BIGINT;
  v_used BIGINT;
  v_res public.media_upload_reservations%ROWTYPE;
BEGIN
  IF p_bucket_id NOT IN ('chat-media', 'flow-media') THEN
    RAISE EXCEPTION 'Invalid media bucket' USING ERRCODE = '22023';
  END IF;

  IF p_object_path NOT LIKE ('account-' || p_account_id::text || '/%') THEN
    RAISE EXCEPTION 'Object path must be scoped to account' USING ERRCODE = '42501';
  END IF;

  IF p_requested_bytes IS NULL OR p_requested_bytes <= 0 OR p_requested_bytes > 16777216 THEN
    RAISE EXCEPTION 'Requested upload size out of bounds (max 16 MiB)' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('media_quota:' || p_account_id::text));

  UPDATE public.media_upload_reservations
  SET status = 'expired'
  WHERE account_id = p_account_id
    AND status = 'pending'
    AND expires_at <= NOW();

  IF NOT public.is_subscription_active(p_account_id) THEN
    RAISE EXCEPTION 'Active subscription required for media uploads (SUBSCRIPTION_INACTIVE)'
      USING ERRCODE = '42501', DETAIL = 'SUBSCRIPTION_INACTIVE';
  END IF;

  IF p_bucket_id = 'flow-media' AND NOT public.has_account_feature(p_account_id, 'feature_advanced_flows') THEN
    RAISE EXCEPTION 'Advanced flows feature required for flow-media'
      USING ERRCODE = '42501', DETAIL = 'FEATURE_NOT_INCLUDED';
  END IF;

  v_allowance := COALESCE(
    (public.get_account_entitlements(p_account_id) ->> 'media_allowance_bytes')::bigint,
    1073741824
  );
  v_used := public.get_account_media_usage_bytes(p_account_id);

  IF (v_used + p_requested_bytes) > v_allowance THEN
    RAISE EXCEPTION 'Media storage quota exceeded (% + % > % bytes)',
      v_used, p_requested_bytes, v_allowance
      USING ERRCODE = 'P0001', DETAIL = 'MEDIA_QUOTA_EXCEEDED';
  END IF;

  -- Match Supabase Storage signed-upload JWT lifetime (2 hours) so a
  -- previously issued signed URL can never outlive its reservation.
  INSERT INTO public.media_upload_reservations (
    account_id, bucket_id, object_path, reserved_bytes, status, expires_at, created_by
  ) VALUES (
    p_account_id,
    p_bucket_id,
    p_object_path,
    p_requested_bytes,
    'pending',
    NOW() + INTERVAL '2 hours',
    p_user_id
  )
  ON CONFLICT (bucket_id, object_path) DO UPDATE
  SET reserved_bytes = EXCLUDED.reserved_bytes,
      status = 'pending',
      expires_at = EXCLUDED.expires_at,
      actual_bytes = NULL
  WHERE public.media_upload_reservations.status IN ('expired', 'released')
     OR public.media_upload_reservations.expires_at <= NOW()
  RETURNING * INTO v_res;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Upload path already reserved or committed' USING ERRCODE = '23505';
  END IF;

  RETURN v_res;
END;
$$;

ALTER FUNCTION public.reserve_media_upload(UUID, TEXT, TEXT, BIGINT, UUID) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.release_media_upload(
  p_reservation_id UUID,
  p_account_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_res public.media_upload_reservations%ROWTYPE;
  v_exists BOOLEAN := FALSE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('media_quota:' || p_account_id::text));

  SELECT * INTO v_res
  FROM public.media_upload_reservations
  WHERE id = p_reservation_id
    AND account_id = p_account_id
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = v_res.bucket_id
      AND o.name = v_res.object_path
  ) INTO v_exists;

  IF v_exists THEN
    PERFORM public.commit_media_upload(p_reservation_id, p_account_id);
    RETURN;
  END IF;

  -- Only release if the signed upload authorization has already expired
  IF v_res.expires_at <= NOW() THEN
    UPDATE public.media_upload_reservations
    SET status = 'expired'
    WHERE id = v_res.id;
  END IF;
END;
$$;

ALTER FUNCTION public.release_media_upload(UUID, UUID) OWNER TO postgres;
