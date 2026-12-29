-- ============================================================
-- 086_media_quota_reservations.sql
-- Concurrency-safe media upload reservations, short-lived signed
-- upload enforcement, and exact byte accounting
-- ============================================================

CREATE TABLE IF NOT EXISTS public.media_upload_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  bucket_id TEXT NOT NULL CHECK (bucket_id IN ('chat-media', 'flow-media')),
  object_path TEXT NOT NULL,
  reserved_bytes BIGINT NOT NULL CHECK (reserved_bytes > 0 AND reserved_bytes <= 16777216),
  actual_bytes BIGINT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'committed', 'released', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bucket_id, object_path)
);

CREATE INDEX IF NOT EXISTS idx_media_reservations_account_pending
  ON public.media_upload_reservations(account_id, status, expires_at);

ALTER TABLE public.media_upload_reservations ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.media_upload_reservations;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.media_upload_reservations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.media_upload_reservations FROM anon, authenticated;
GRANT SELECT ON public.media_upload_reservations TO authenticated;

DROP POLICY IF EXISTS media_upload_reservations_select ON public.media_upload_reservations;
CREATE POLICY media_upload_reservations_select
  ON public.media_upload_reservations
  FOR SELECT
  TO authenticated
  USING (public.is_account_member(account_id));

-- Accurate usage = accepted storage objects + active unexpired pending reservations
-- not yet materialized in storage.objects (prevents double counting).
CREATE OR REPLACE FUNCTION public.get_account_media_usage_bytes(
  p_account_id UUID
) RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH accepted AS (
    SELECT COALESCE(
      SUM(
        CASE
          WHEN (o.metadata ->> 'size') ~ '^[0-9]+$' THEN (o.metadata ->> 'size')::bigint
          ELSE 0
        END
      ),
      0
    )::bigint AS bytes
    FROM storage.objects o
    WHERE o.bucket_id IN ('chat-media', 'flow-media')
      AND (storage.foldername(o.name))[1] = ('account-' || p_account_id::text)
  ),
  pending_res AS (
    SELECT COALESCE(SUM(r.reserved_bytes), 0)::bigint AS bytes
    FROM public.media_upload_reservations r
    WHERE r.account_id = p_account_id
      AND r.status = 'pending'
      AND r.expires_at > NOW()
      AND NOT EXISTS (
        SELECT 1
        FROM storage.objects o
        WHERE o.bucket_id = r.bucket_id
          AND o.name = r.object_path
      )
  )
  SELECT (accepted.bytes + pending_res.bytes)::bigint
  FROM accepted, pending_res;
$$;

ALTER FUNCTION public.get_account_media_usage_bytes(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_account_media_usage_bytes(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_account_media_usage_bytes(UUID) TO authenticated, service_role;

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

  -- Reconcile expired pending reservations first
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

  INSERT INTO public.media_upload_reservations (
    account_id, bucket_id, object_path, reserved_bytes, status, expires_at, created_by
  ) VALUES (
    p_account_id,
    p_bucket_id,
    p_object_path,
    p_requested_bytes,
    'pending',
    NOW() + INTERVAL '5 minutes',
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
REVOKE ALL ON FUNCTION public.reserve_media_upload(UUID, TEXT, TEXT, BIGINT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_media_upload(UUID, TEXT, TEXT, BIGINT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.commit_media_upload(
  p_reservation_id UUID,
  p_account_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_res public.media_upload_reservations%ROWTYPE;
  v_actual BIGINT;
  v_allowance BIGINT;
  v_used BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('media_quota:' || p_account_id::text));

  SELECT * INTO v_res
  FROM public.media_upload_reservations
  WHERE id = p_reservation_id
    AND account_id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found' USING ERRCODE = '22023';
  END IF;

  SELECT
    CASE
      WHEN (o.metadata ->> 'size') ~ '^[0-9]+$' THEN (o.metadata ->> 'size')::bigint
      ELSE NULL
    END
  INTO v_actual
  FROM storage.objects o
  WHERE o.bucket_id = v_res.bucket_id
    AND o.name = v_res.object_path;

  IF v_actual IS NULL THEN
    UPDATE public.media_upload_reservations
    SET status = 'released'
    WHERE id = v_res.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'object_missing');
  END IF;

  v_allowance := COALESCE(
    (public.get_account_entitlements(p_account_id) ->> 'media_allowance_bytes')::bigint,
    1073741824
  );
  v_used := public.get_account_media_usage_bytes(p_account_id);

  -- Reject if browser uploaded a larger file than reserved or exceeded allowance
  IF v_actual > v_res.reserved_bytes OR v_used > v_allowance THEN
    UPDATE public.media_upload_reservations
    SET status = 'released', actual_bytes = v_actual
    WHERE id = v_res.id;
    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'size_exceeded',
      'reserved_bytes', v_res.reserved_bytes,
      'actual_bytes', v_actual,
      'bucket_id', v_res.bucket_id,
      'object_path', v_res.object_path
    );
  END IF;

  UPDATE public.media_upload_reservations
  SET status = 'committed',
      actual_bytes = v_actual
  WHERE id = v_res.id;

  RETURN jsonb_build_object(
    'ok', true,
    'actual_bytes', v_actual,
    'bucket_id', v_res.bucket_id,
    'object_path', v_res.object_path
  );
END;
$$;

ALTER FUNCTION public.commit_media_upload(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.commit_media_upload(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_media_upload(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.release_media_upload(
  p_reservation_id UUID,
  p_account_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.media_upload_reservations
  SET status = 'released'
  WHERE id = p_reservation_id
    AND account_id = p_account_id
    AND status = 'pending';
END;
$$;

ALTER FUNCTION public.release_media_upload(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_media_upload(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_media_upload(UUID, UUID) TO service_role;

-- Block direct unreserved authenticated uploads to flow-media & chat-media
DROP POLICY IF EXISTS "Members can upload flow media" ON storage.objects;
CREATE POLICY "Members can upload flow media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'flow-media'
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.media_upload_reservations r
        ON r.account_id = p.account_id
       AND r.bucket_id = 'flow-media'
       AND r.object_path = name
       AND r.status = 'pending'
       AND r.expires_at > NOW()
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.has_account_feature(p.account_id, 'feature_advanced_flows')
    )
  );

DROP POLICY IF EXISTS "Members can upload chat media" ON storage.objects;
CREATE POLICY "Members can upload chat media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'chat-media'
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.media_upload_reservations r
        ON r.account_id = p.account_id
       AND r.bucket_id = 'chat-media'
       AND r.object_path = name
       AND r.status = 'pending'
       AND r.expires_at > NOW()
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.is_subscription_active(p.account_id)
    )
  );
