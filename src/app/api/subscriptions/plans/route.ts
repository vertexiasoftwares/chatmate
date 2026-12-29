import { NextResponse } from 'next/server';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';

/**
 * GET /api/subscriptions/plans
 *
 * Returns available subscription plans and configurable manual payment
 * receiving methods from the database. Never hardcodes pricing or
 * receiving credentials.
 */
export async function GET() {
  try {
    await getCurrentAccount();
    const db = supabaseAdmin();

    const [plansRes, methodsRes] = await Promise.all([
      db
        .from('subscription_plans')
        .select('*')
        .eq('is_available', true)
        .order('sort_order', { ascending: true }),
      db
        .from('payment_receiving_accounts')
        .select('method, label, is_enabled, account_title, account_number, iban, bank_name, instructions')
        .order('method', { ascending: true }),
    ]);

    if (plansRes.error) {
      return NextResponse.json({ error: plansRes.error.message }, { status: 500 });
    }
    if (methodsRes.error) {
      return NextResponse.json({ error: methodsRes.error.message }, { status: 500 });
    }

    return NextResponse.json({
      plans: plansRes.data ?? [],
      payment_methods: methodsRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
