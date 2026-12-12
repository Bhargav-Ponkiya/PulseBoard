'use client';

import { useEffect } from 'react';

/** Starts waking the free-tier backend as soon as the landing page loads. */
export function WakePing() {
  useEffect(() => {
    void fetch('/api/health', { cache: 'no-store' }).catch(() => undefined);
  }, []);
  return null;
}
