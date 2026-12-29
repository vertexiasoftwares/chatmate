import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

export async function GET() {
  try {
    const { adminDb } = await requirePlatformAdmin();
    const { data, error } = await adminDb
      .from('subscription_plans')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ plans: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { userId, adminDb } = await requirePlatformAdmin();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Plan id is required.' }, { status: 400 });
    }

    const intField = (key: string, min = 0) => {
      const v = body?.[key];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < min) {
        throw new Error(`Invalid integer value for ${key}`);
      }
      return v;
    };

    const boolField = (key: string) => {
      const v = body?.[key];
      if (typeof v !== 'boolean') {
        throw new Error(`Invalid boolean value for ${key}`);
      }
      return v;
    };

    let patch: Record<string, unknown>;
    try {
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!name) throw new Error('Plan name is required');
      patch = {
        name,
        monthly_price_pkr: intField('monthly_price_pkr', 0),
        duration_days: intField('duration_days', 1),
        assisted_setup_fee_pkr: intField('assisted_setup_fee_pkr', 0),
        max_team_members: intField('max_team_members', 1),
        max_contacts: intField('max_contacts', 1),
        max_monthly_broadcast_recipients: intField('max_monthly_broadcast_recipients', 0),
        media_allowance_bytes: intField('media_allowance_bytes', 0),
        feature_shared_inbox: boolField('feature_shared_inbox'),
        feature_sales_pipelines: boolField('feature_sales_pipelines'),
        feature_basic_automations: boolField('feature_basic_automations'),
        feature_advanced_flows: boolField('feature_advanced_flows'),
        feature_ai_assistant: boolField('feature_ai_assistant'),
        feature_developer_api: boolField('feature_developer_api'),
        is_available: boolField('is_available'),
      };
    } catch (valErr) {
      return NextResponse.json(
        { error: valErr instanceof Error ? valErr.message : 'Invalid plan payload' },
        { status: 400 }
      );
    }

    const { data: updated, error } = await adminDb
      .from('subscription_plans')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Plan update failed.' }, { status: 400 });
    }

    await adminDb.from('admin_audit_logs').insert({
      admin_user_id: userId,
      action: 'plan_updated',
      metadata: {
        plan_id: id,
        monthly_price_pkr: patch.monthly_price_pkr,
        is_available: patch.is_available,
      },
    });

    return NextResponse.json({ plan: updated });
  } catch (err) {
    return toErrorResponse(err);
  }
}
