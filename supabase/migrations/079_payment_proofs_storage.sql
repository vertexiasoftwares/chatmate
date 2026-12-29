-- ============================================================
-- 079_payment_proofs_storage.sql
-- Private storage bucket & RLS for manual payment proofs
-- ============================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  FALSE,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Workspace admins can upload payment proofs" ON storage.objects;
CREATE POLICY "Workspace admins can upload payment proofs"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Workspace admins and platform admins can read payment proofs" ON storage.objects;
CREATE POLICY "Workspace admins and platform admins can read payment proofs"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      public.is_platform_admin(auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.user_id = auth.uid()
          AND p.account_role IN ('owner', 'admin')
          AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
      )
    )
  );

DROP POLICY IF EXISTS "Workspace admins can delete own payment proofs" ON storage.objects;
CREATE POLICY "Workspace admins can delete own payment proofs"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      public.is_platform_admin(auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.user_id = auth.uid()
          AND p.account_role IN ('owner', 'admin')
          AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
      )
    )
  );
