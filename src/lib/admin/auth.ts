import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';

export interface PlatformAdminContext {
  userId: string;
  email: string | null;
  userSupabase: SupabaseClient;
  adminDb: SupabaseClient;
}

/**
 * Server-side verification for Vertexia platform administrators.
 *
 * Completely independent of customer workspace roles (`profiles.account_role`)
 * and workspace subscription status (`account_subscriptions.status`).
 * Always queries `platform_admins` for `is_active = TRUE`.
 */
export async function requirePlatformAdmin(): Promise<PlatformAdminContext> {
  const userSupabase = await createClient();
  const {
    data: { user },
    error: userErr,
  } = await userSupabase.auth.getUser();

  if (userErr || !user) {
    throw new UnauthorizedError('Authentication required');
  }

  const adminDb = supabaseAdmin();
  const { data: adminRow, error: adminErr } = await adminDb
    .from('platform_admins')
    .select('user_id, is_active')
    .eq('user_id', user.id)
    .maybeSingle();

  if (adminErr || !adminRow || adminRow.is_active !== true) {
    throw new ForbiddenError('Vertexia platform administrator access required');
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    userSupabase,
    adminDb,
  };
}

export async function getPlatformAdminStatus(): Promise<
  | { status: 'unauthenticated' }
  | { status: 'forbidden'; userId: string; email: string | null }
  | { status: 'authorized'; ctx: PlatformAdminContext }
> {
  const userSupabase = await createClient();
  const {
    data: { user },
    error: userErr,
  } = await userSupabase.auth.getUser();

  if (userErr || !user) {
    return { status: 'unauthenticated' };
  }

  const adminDb = supabaseAdmin();
  const { data: adminRow } = await adminDb
    .from('platform_admins')
    .select('user_id, is_active')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!adminRow || adminRow.is_active !== true) {
    return { status: 'forbidden', userId: user.id, email: user.email ?? null };
  }

  return {
    status: 'authorized',
    ctx: {
      userId: user.id,
      email: user.email ?? null,
      userSupabase,
      adminDb,
    },
  };
}

export function formatKarachiDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatKarachiDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
