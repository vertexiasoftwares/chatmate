import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

function safeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

/**
 * Verify scheduler requests from Vercel Cron (`Authorization: Bearer <CRON_SECRET>`)
 * or external/local cron pingers (`x-cron-secret: <AUTOMATION_CRON_SECRET>`).
 */
export function verifyCronSecret(request: Request): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const autoSecret = process.env.AUTOMATION_CRON_SECRET?.trim();

  if (!cronSecret && !autoSecret) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const xCron = (request.headers.get('x-cron-secret') ?? '').trim();

  const matchesBearer = Boolean(cronSecret && bearer && safeEqual(bearer, cronSecret));
  const matchesXCron = Boolean(autoSecret && xCron && safeEqual(xCron, autoSecret));
  const matchesLegacyBearer = Boolean(autoSecret && bearer && safeEqual(bearer, autoSecret));

  if (!matchesBearer && !matchesXCron && !matchesLegacyBearer) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return null;
}
