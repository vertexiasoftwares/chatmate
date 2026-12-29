-- ============================================================
-- 088_media_release_and_consent_followups.sql
-- Prevent releasing a media reservation if the object already
-- materialized in storage.objects; add cleanup helper
-- ============================================================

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

  -- Never release capacity while an uploaded object exists in storage.objects
  IF v_exists THEN
    PERFORM public.commit_media_upload(p_reservation_id, p_account_id);
    RETURN;
  END IF;

  UPDATE public.media_upload_reservations
  SET status = 'released'
  WHERE id = v_res.id;
END;
$$;

ALTER FUNCTION public.release_media_upload(UUID, UUID) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.cleanup_expired_media_reservations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  UPDATE public.media_upload_reservations
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at <= NOW();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

ALTER FUNCTION public.cleanup_expired_media_reservations() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cleanup_expired_media_reservations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_media_reservations() TO service_role;
