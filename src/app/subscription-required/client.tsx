'use client';

import { AuthProvider } from '@/hooks/use-auth';
import { SubscriptionPortal } from '@/components/subscriptions/subscription-portal';

export function SubscriptionRequiredClient() {
  return (
    <AuthProvider>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <SubscriptionPortal mode="onboarding" />
      </div>
    </AuthProvider>
  );
}
