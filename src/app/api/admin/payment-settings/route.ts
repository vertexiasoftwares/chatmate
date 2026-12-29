import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

const METHODS = ['bank_transfer', 'jazzcash', 'easypaisa'] as const;

export async function GET() {
  try {
    const { adminDb } = await requirePlatformAdmin();
    const { data, error } = await adminDb
      .from('payment_receiving_accounts')
      .select('method, label, is_enabled, account_title, account_number, iban, bank_name, instructions, updated_at')
      .order('method', { ascending: true });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ methods: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { userId, adminDb } = await requirePlatformAdmin();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

    const method = typeof body?.method === 'string' ? body.method.trim() : '';
    if (!METHODS.includes(method as (typeof METHODS)[number])) {
      return NextResponse.json({ error: 'Invalid payment method.' }, { status: 400 });
    }

    const isEnabled = Boolean(body?.is_enabled);
    const cleanStr = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

    const accountTitle = cleanStr(body?.account_title);
    const accountNumber = cleanStr(body?.account_number);
    const iban = cleanStr(body?.iban);
    const bankName = cleanStr(body?.bank_name);
    const instructions = cleanStr(body?.instructions);

    if (isEnabled) {
      if (!accountTitle || (!accountNumber && !iban)) {
        return NextResponse.json(
          {
            error:
              'Account title and account/wallet number (or IBAN) are required before enabling a payment method.',
          },
          { status: 400 }
        );
      }
      if (method === 'bank_transfer' && !bankName) {
        return NextResponse.json(
          { error: 'Bank name is required before enabling Bank Transfer.' },
          { status: 400 }
        );
      }
    }

    const { data: updated, error } = await adminDb
      .from('payment_receiving_accounts')
      .update({
        is_enabled: isEnabled,
        account_title: accountTitle,
        account_number: accountNumber ?? iban,
        iban,
        bank_name: bankName,
        instructions,
      })
      .eq('method', method)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Update failed' }, { status: 400 });
    }

    await adminDb.from('admin_audit_logs').insert({
      admin_user_id: userId,
      action: 'payment_method_updated',
      metadata: {
        method,
        is_enabled: isEnabled,
      },
    });

    return NextResponse.json({ method: updated });
  } catch (err) {
    return toErrorResponse(err);
  }
}
