# ChatMate CRM by Vertexia — Production Deployment Checklist

This checklist covers environment variables, authentication, scheduling, and commercial hosting requirements without exposing any secrets.

## 1. Environment Variables (Vercel Project Settings)

Configure these in **Production** (and Preview where appropriate):

| Variable | Visibility | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Production Supabase project URL (`https://<ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anon/publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | Privileged key for admin, cron workers, and webhook persistence. Never expose to client. |
| `ENCRYPTION_KEY` | Server-only | **64-char hex string** (32 bytes) for AES-256-GCM encryption of WhatsApp & AI keys. Keep identical when migrating existing encrypted rows, or use `npm run secrets:reencrypt`. |
| `META_APP_ID` | Server-only / Config | Meta Developer App ID. |
| `META_APP_SECRET` | Server-only | Used to verify `X-Hub-Signature-256` on `POST /api/whatsapp/webhook`. |
| `AUTOMATION_CRON_SECRET` | Server-only | High-entropy secret sent as `Authorization: Bearer <secret>` by the scheduler. |
| `NEXT_PUBLIC_SITE_URL` | Public | Canonical production URL (e.g., `https://app.chatmate.pk`), no trailing slash. |

## 2. Supabase Authentication & Custom SMTP

In **Supabase Dashboard → Authentication → URL Configuration**:
- **Site URL**: `https://<production-domain>`
- **Redirect URLs**:
  - `https://<production-domain>/**`
  - `http://localhost:3000/**` (development only)

In **Supabase Dashboard → Authentication → SMTP Settings**:
- Built-in Supabase email is rate-limited for development only and **not** suitable for commercial signups.
- Configure a custom SMTP provider (e.g., **Resend** or **Brevo** free/low-cost tiers for initial testing, upgrading as volume grows) with a verified domain sender such as `noreply@<your-domain>` and **ChatMate CRM by Vertexia** branding.
- Customize **Confirm signup**, **Reset password**, and **Magic Link** templates in Supabase Auth → Email Templates to reference **ChatMate CRM by Vertexia**.

## 3. Scheduler & Background Workers

`vercel.json` defines 1-minute (`* * * * *`) cron schedules for:
- `/api/whatsapp/webhook/cron` — durable inbound WhatsApp event processing
- `/api/broadcasts/cron` — persistent broadcast delivery queue
- `/api/automations/cron` — delayed automation wait steps
- `/api/flows/cron` — flow timeout / waiting-step recovery

See `docs/scheduler-and-cron.md` for `CRON_SECRET` / `AUTOMATION_CRON_SECRET` authentication and cleanup endpoints.

## 4. Commercial Plan Requirements (Do Not Assume Free Tiers Suffice)

- **Vercel**: Hobby plan only allows daily cron jobs; **Vercel Pro** (or an external 1-minute authenticated cron runner) is required for `* * * * *` background workers and higher serverless execution timeouts.
- **Supabase**: Free tier pauses after inactivity, caps storage at 1 GB / DB at 500 MB, and has no Point-in-Time Recovery (PITR). Commercial multi-tenant workloads (especially Starter 1 GB / Business 5 GB media allowances) require **Supabase Pro** with automated daily backups and PITR enabled.

## 5. Monitoring, Backups & Admin Security

- Enable Vercel Runtime Logs / Log Drains and an error-tracking integration (e.g., Sentry) before onboarding paying businesses.
- Verify `platform_admins` contains only authorized Vertexia operators (see `docs/platform-admin-bootstrap.md`).
- Configure at least one receiving account in `/admin/payment-settings` before opening customer checkout.
