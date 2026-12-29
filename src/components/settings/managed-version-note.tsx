'use client';

import { useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';

const DISMISSED_KEY = 'wacrm:managed-version-note-dismissed';
const MOVE_GUIDE_URL =
  'https://fabulacrm.tech/cloud/from-wacrm?utm_source=wacrm&utm_medium=app&utm_content=settings';

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

export function ManagedVersionNote() {
  return null;
}
