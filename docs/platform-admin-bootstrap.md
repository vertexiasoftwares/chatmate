# Vertexia Platform Administrator Bootstrap

`platform_admins` is completely separate from customer workspace roles (`owner`, `admin`, `agent`, `viewer` in `profiles.account_role`). Customer signups never receive platform administrator privileges, and client-side writes to `platform_admins` are blocked by RLS and table grants.

## Bootstrapping an Administrator

1. Create or locate the Vertexia operator's user account in Supabase Dashboard → **Authentication → Users** and copy their `user_id` (`UUID`).
2. In Supabase Dashboard → **SQL Editor** (or via a privileged `service_role` migration/script), insert the user into `public.platform_admins`:

```sql
INSERT INTO public.platform_admins (user_id, is_active, note)
VALUES ('<USER_UUID>', TRUE, 'Initial Vertexia super admin')
ON CONFLICT (user_id) DO UPDATE
SET is_active = TRUE,
    updated_at = NOW();
```

3. To revoke platform admin access, set `is_active = FALSE` (preserving audit log history):

```sql
UPDATE public.platform_admins
SET is_active = FALSE,
    updated_at = NOW()
WHERE user_id = '<USER_UUID>';
```
