import { NextResponse } from 'next/server';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { getAccountUsageSummary } from '@/lib/subscriptions/guard';

/**
 * GET /api/account/subscription
 *
 * Returns the caller's workspace subscription status, plan, billing window,
 * usage counts (team members, contacts, broadcast recipient slots, media
 * storage bytes), and enabled feature flags.
 *
 * Intentionally uses `getCurrentAccount()` (not `requireSubscribedAccount`)
 * so pending_payment, expired, and suspended workspaces can inspect their
 * status and usage.
 */
export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const summary = await getAccountUsageSummary(ctx.accountId);
    return NextResponse.json(summary);
  } catch (err) {
    return toErrorResponse(err);
  }
}
