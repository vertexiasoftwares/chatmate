import { NextResponse } from 'next/server';
import { requireSubscribedRole, toErrorResponse } from '@/lib/auth/account';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireSubscribedRole('agent');
    const { id } = await params;

    const body = (await request.json().catch(() => null)) as {
      status?: unknown;
      source?: unknown;
    } | null;

    const status = body?.status;
    const source = typeof body?.source === 'string' ? body.source.trim() : '';

    if (status !== 'opted_in' && status !== 'opted_out') {
      return NextResponse.json(
        { error: "status must be 'opted_in' or 'opted_out'" },
        { status: 400 }
      );
    }
    if (source.length < 3 || source.length > 120) {
      return NextResponse.json(
        { error: 'Consent source/evidence must be between 3 and 120 characters.' },
        { status: 400 }
      );
    }

    const { error } = await ctx.supabase.rpc('record_contact_marketing_consent', {
      p_account_id: ctx.accountId,
      p_contact_id: id,
      p_status: status,
      p_source: source,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, status });
  } catch (err) {
    return toErrorResponse(err);
  }
}
