'use client';

import { Button } from '@/components/ui';
import { MinimalLayout } from '@/components/minimal-layout';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <MinimalLayout>
      <h1 className="font-display text-2xl font-semibold tracking-tight">Something broke on this page</h1>
      <p className="mt-2 text-sm text-ink-2">Reload to try again. If it keeps happening, the details below help with a bug report.</p>
      {error.digest && <p className="mt-3 font-mono text-xs text-ink-3">Reference: {error.digest}</p>}
      <Button variant="primary" className="mt-6" onClick={reset}>
        Try again
      </Button>
    </MinimalLayout>
  );
}
