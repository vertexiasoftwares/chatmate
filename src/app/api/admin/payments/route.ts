import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

export async function GET(request: Request) {
  try {
    const { adminDb } = await requirePlatformAdmin();
    const url = new URL(request.url);
    const statusFilter = url.searchParams.get('status') ?? 'all';

    let query = adminDb
      .from('payment_submissions')
      .select(
        'id, account_id, plan_id, plan_price_snapshot_pkr, assisted_setup_fee_pkr, amount_pkr, currency, payment_method, payment_reference, proof_storage_path, status, reviewed_by, reviewed_at, rejection_reason, submitted_at'
      )
      .order('submitted_at', { ascending: false })
      .limit(100);

    if (statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected') {
      query = query.eq('status', statusFilter);
    }

    const [paymentsRes, allRefsRes, accountsRes, ownersRes] = await Promise.all([
      query,
      adminDb
        .from('payment_submissions')
        .select('id, account_id, payment_method, payment_reference')
        .neq('status', 'rejected'),
      adminDb.from('accounts').select('id, name, business_phone'),
      adminDb
        .from('profiles')
        .select('account_id, full_name, email')
        .eq('account_role', 'owner'),
    ]);

    if (paymentsRes.error) {
      return NextResponse.json({ error: paymentsRes.error.message }, { status: 500 });
    }

    const accountMap = new Map((accountsRes.data ?? []).map((a) => [a.id, a]));
    const ownerMap = new Map((ownersRes.data ?? []).map((o) => [o.account_id, o]));

    // Detect suspicious cross-business reuse of (payment_method, normalized reference)
    const refAccounts = new Map<string, Set<string>>();
    for (const r of allRefsRes.data ?? []) {
      const key = `${r.payment_method}:${(r.payment_reference ?? '').trim().toLowerCase()}`;
      if (!refAccounts.has(key)) refAccounts.set(key, new Set());
      refAccounts.get(key)!.add(r.account_id);
    }

    const rows = await Promise.all(
      (paymentsRes.data ?? []).map(async (p) => {
        const acct = accountMap.get(p.account_id);
        const owner = ownerMap.get(p.account_id);
        const refKey = `${p.payment_method}:${(p.payment_reference ?? '').trim().toLowerCase()}`;
        const crossBusinessReuse = (refAccounts.get(refKey)?.size ?? 0) > 1;

        let signedProofUrl: string | null = null;
        if (p.proof_storage_path) {
          const { data: signed } = await adminDb.storage
            .from('payment-proofs')
            .createSignedUrl(p.proof_storage_path, 300);
          signedProofUrl = signed?.signedUrl ?? null;
        }

        return {
          ...p,
          business_name: acct?.name ?? 'Unknown',
          business_phone: acct?.business_phone ?? null,
          owner_name: owner?.full_name ?? null,
          owner_email: owner?.email ?? null,
          cross_business_duplicate: crossBusinessReuse,
          signed_proof_url: signedProofUrl,
        };
      })
    );

    return NextResponse.json({ payments: rows });
  } catch (err) {
    return toErrorResponse(err);
  }
}
