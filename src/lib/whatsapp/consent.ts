import type { SupabaseClient } from '@supabase/supabase-js';

const OPT_OUT_KEYWORDS = new Set([
  'stop',
  'unsubscribe',
  'opt out',
  'opt-out',
  'optout',
]);

/**
 * Match explicit whole-message opt-out keywords (case/whitespace normalized).
 * Avoids accidental substring matches in normal sentences.
 */
export function matchOptOutKeyword(text: string | null | undefined): string | null {
  if (!text) return null;
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;
  return OPT_OUT_KEYWORDS.has(normalized) ? normalized.toUpperCase() : null;
}

export function normalizeDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/[^0-9]/g, '');
}

/**
 * Marketing templates require explicit opt-in and respect opt-outs.
 * Utility / Authentication service communications remain permitted when
 * legitimately requested, unless suppressed by applicable rules.
 */
export function isTemplatePromotional(category: string | null | undefined): boolean {
  const norm = (category ?? '').trim().toUpperCase();
  if (norm === 'UTILITY' || norm === 'AUTHENTICATION') {
    return false;
  }
  return true;
}

export async function checkMarketingConsentForPhone(
  db: SupabaseClient,
  accountId: string,
  phone: string
): Promise<{ allowed: boolean; reason?: 'opted_out' | 'missing_consent' }> {
  const norm = normalizeDigits(phone);
  if (!norm) return { allowed: false, reason: 'missing_consent' };

  const { data: optOut } = await db
    .from('whatsapp_opt_outs')
    .select('id')
    .eq('account_id', accountId)
    .eq('phone_normalized', norm)
    .maybeSingle();

  if (optOut) {
    return { allowed: false, reason: 'opted_out' };
  }

  const { data: contacts } = await db
    .from('contacts')
    .select('id, phone, marketing_consent_status')
    .eq('account_id', accountId)
    .eq('marketing_consent_status', 'opted_in');

  const hasOptedInContact = (contacts ?? []).some(
    (c) => normalizeDigits(c.phone) === norm
  );

  if (!hasOptedInContact) {
    return { allowed: false, reason: 'missing_consent' };
  }

  return { allowed: true };
}
