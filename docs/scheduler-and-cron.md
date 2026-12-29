# Production Scheduling & Cron Configuration

ChatMate CRM relies on four protected HTTP scheduler endpoints:

- `GET /api/whatsapp/webhook/cron` (`maxDuration = 60`): Processes durable `webhook_inbound_events` in bounded batches (`10` events / `45s` budget) with `FOR UPDATE SKIP LOCKED`, bounded retries, and `14`-day processed event cleanup.
- `GET /api/broadcasts/cron` (`maxDuration = 60`): Drains bounded batches (`20` recipients / `45s` budget) from `broadcast_recipients` via `claim_broadcast_jobs()`, and cleans up expired `rate_limit_buckets` and `media_upload_reservations`.
- `GET /api/automations/cron`: Expires lapsed `wait_for_reply` runs, requeues stalled claims, and resumes due `automation_pending_executions`.
- `GET /api/flows/cron`: Sweeps timed-out `flow_runs`.

## Vercel Plan Limits & Authentication

- **Vercel Pro**: Supports per-minute cron schedules (`* * * * *` in `vercel.json`) and up to `800s` `maxDuration`.
- **Vercel Hobby**: Limited to once-per-day cron frequency (`0 0 * * *`, `0 1 * * *`, etc. — currently configured in `vercel.json` for Phase 08B internal testing). For Hobby or non-Vercel hosts, trigger endpoints manually or via an external scheduler with `Authorization: Bearer <AUTOMATION_CRON_SECRET>`.
- **Restoring Commercial Production Schedules (Vercel Pro)**:
  When upgrading to Vercel Pro, restore `vercel.json` to:
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "crons": [
      { "path": "/api/whatsapp/webhook/cron", "schedule": "* * * * *" },
      { "path": "/api/broadcasts/cron", "schedule": "* * * * *" },
      { "path": "/api/automations/cron", "schedule": "* * * * *" },
      { "path": "/api/flows/cron", "schedule": "*/5 * * * *" }
    ]
  }
  ```
- **Authentication**:
  - Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
  - Localhost / external schedulers can send either `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <AUTOMATION_CRON_SECRET>`.
  - Both are verified with `crypto.timingSafeEqual` in `src/lib/cron/auth.ts`.

## Durable Inbound Webhook Processing

`POST /api/whatsapp/webhook` validates body size (`4 MB` cap), HMAC-SHA256 signature (`META_APP_SECRET`), and persists the event into `webhook_inbound_events` (`ON CONFLICT (dedupe_key) DO NOTHING`) **before** returning `200 OK`. If persistence fails, it returns `503` so Meta retries. One bounded worker batch runs in `after()`, and `/api/whatsapp/webhook/cron` retries or drains any remaining/interrupted events.
