import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

export async function GET(request: Request) {
  try {
    const { adminDb } = await requirePlatformAdmin();
    const url = new URL(request.url);
    const actionFilter = url.searchParams.get('action') ?? 'all';
    const accountFilter = url.searchParams.get('account_id') ?? 'all';
    const adminFilter = url.searchParams.get('admin_user_id') ?? 'all';
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');

    let query = adminDb
      .from('admin_audit_logs')
      .select('id, admin_user_id, account_id, action, payment_submission_id, metadata, created_at')
      .order('created_at', { ascending: false })
      .limit(200);

    if (actionFilter !== 'all') query = query.eq('action', actionFilter);
    if (accountFilter !== 'all') query = query.eq('account_id', accountFilter);
    if (adminFilter !== 'all') query = query.eq('admin_user_id', adminFilter);
    if (from) query = query.gte('created_at', from);
    if (to) query = query.lte('created_at', to);

    const [logsRes, accountsRes, profilesRes] = await Promise.all([
      query,
      adminDb.from('accounts').select('id, name'),
      adminDb.from('profiles').select('user_id, full_name, email'),
    ]);

    if (logsRes.error) {
      return NextResponse.json({ error: logsRes.error.message }, { status: 500 });
    }

    const acctMap = new Map((accountsRes.data ?? []).map((a) => [a.id, a.name]));
    const profMap = new Map((profilesRes.data ?? []).map((p) => [p.user_id, p]));

    const logs = (logsRes.data ?? []).map((l) => {
      const adm = l.admin_user_id ? profMap.get(l.admin_user_id) : null;
      return {
        ...l,
        business_name: l.account_id ? acctMap.get(l.account_id) ?? '—' : 'Platform',
        admin_email: adm?.email ?? l.admin_user_id ?? '—',
      };
    });

    return NextResponse.json({ logs });
  } catch (err) {
    return toErrorResponse(err);
  }
}
