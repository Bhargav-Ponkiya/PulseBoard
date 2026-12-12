'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { MinimalLayout } from '@/components/minimal-layout';
import { ButtonLink, ErrorState, Notice } from '@/components/ui';
import { WakeGate } from '@/components/wake-gate';
import { ApiError, startDemoSession } from '@/lib/api';

function DemoStarter() {
  const router = useRouter();
  const [error, setError] = useState<ApiError | null>(null);
  const started = useRef(false);

  const start = async (): Promise<void> => {
    setError(null);
    try {
      const session = await startDemoSession();
      router.replace(`/app/${session.projectId}`);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', 'Could not open the demo.'));
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  });

  if (error?.code === 'DEMO_PAUSED' || error?.status === 503) {
    return (
      <MinimalLayout>
        <h1 className="font-display text-2xl font-semibold tracking-tight">The live demo is paused</h1>
        <p className="mt-2 text-sm text-ink-2">It is switched off for maintenance or to protect the free-tier limits. You can still create a free workspace and send your own logs.</p>
        <ButtonLink href="/register" variant="primary" className="mt-6">
          Create a workspace
        </ButtonLink>
      </MinimalLayout>
    );
  }
  if (error) {
    return (
      <MinimalLayout>
        {error.status === 429 ? <Notice tone="warn">{error.message}</Notice> : <ErrorState message={error.message} onRetry={start} />}
      </MinimalLayout>
    );
  }
  return (
    <div className="flex min-h-screen items-center justify-center" aria-busy="true">
      <p className="text-sm text-ink-3">Opening the demo workspace…</p>
    </div>
  );
}

export default function DemoPage() {
  return (
    <WakeGate>
      <DemoStarter />
    </WakeGate>
  );
}
