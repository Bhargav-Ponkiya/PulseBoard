'use client';

import { Check, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/format';
import type { PlatformStatus } from '@/lib/types';
import { Logo } from './logo';

const SERVICES = ['api-gateway', 'ingestor-service', 'alert-service', 'poller-service'] as const;
const LABELS: Record<string, string> = {
  'api-gateway': 'API gateway',
  'ingestor-service': 'Ingestor',
  'alert-service': 'Alert service',
  'poller-service': 'Poller',
};
const SHOW_SCREEN_AFTER_MS = 1200;
const POLL_MS = 3000;

type ServiceState = { status: 'waiting' | 'ok' | 'degraded'; readyAt: number | null; detail: string | null };

/**
 * The backend runs on a free host that sleeps when idle. This gate checks
 * /status and, if the services are not ready within ~1 s, explains the wait
 * and shows each service coming up, with the measured time.
 */
export function WakeGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [showScreen, setShowScreen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [states, setStates] = useState<Record<string, ServiceState>>(() =>
    Object.fromEntries(SERVICES.map((s) => [s, { status: 'waiting', readyAt: null, detail: null }])),
  );
  const started = useRef(Date.now());

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const screenTimer = setTimeout(() => setShowScreen(true), SHOW_SCREEN_AFTER_MS);
    const tick = setInterval(() => setElapsed(Date.now() - started.current), 250);

    const poll = async (): Promise<void> => {
      try {
        const status = await api<PlatformStatus>('/status', { auth: false, timeoutMs: 10_000 });
        if (stopped) return;
        const now = Date.now() - started.current;
        setStates((prev) => {
          const next = { ...prev };
          for (const name of SERVICES) {
            const probe = status.services.find((s) => s.name === name);
            const ok = probe?.status === 'ok';
            next[name] = {
              status: ok ? 'ok' : probe?.status === 'degraded' ? 'degraded' : 'waiting',
              readyAt: ok ? (prev[name].readyAt ?? now) : null,
              detail: probe?.detail ?? null,
            };
          }
          return next;
        });
        // Services absent from SERVICE_HEALTH_URLS (separate deployments) count as ready.
        const allOk = SERVICES.every((name) => {
          const probe = status.services.find((s) => s.name === name);
          return !probe || probe.status === 'ok';
        });
        if (allOk) {
          setTimeout(() => !stopped && setReady(true), 400);
          return;
        }
      } catch {
        // Gateway still asleep: keep waiting.
      }
      if (!stopped) timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(screenTimer);
      clearInterval(tick);
    };
  }, []);

  if (ready) return <>{children}</>;
  if (!showScreen) return <div className="min-h-screen" aria-busy="true" />;

  const readyCount = SERVICES.filter((s) => states[s].status === 'ok').length;
  return (
    <main id="main" className="hairline-grid flex min-h-screen items-center justify-center px-4 py-16">
      <div className="w-full max-w-md animate-fade-up">
        <Logo />
        <h1 className="mt-8 font-display text-2xl font-semibold tracking-tight">Waking the services</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          PulseBoard runs on a free host that sleeps after 15 minutes without visitors. A cold start usually takes{' '}
          <span className="text-ink">30 to 90 seconds</span>. This page continues on its own.
        </p>
        <div className="card mt-6 divide-y divide-line" role="status" aria-live="polite">
          {SERVICES.map((name) => {
            const state = states[name];
            return (
              <div key={name} className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-3">
                  {state.status === 'ok' ? (
                    <Check className="h-4 w-4 text-ok" aria-hidden />
                  ) : (
                    <Loader2 className={cn('h-4 w-4 animate-spin', state.status === 'degraded' ? 'text-warn' : 'text-ink-3')} aria-hidden />
                  )}
                  <div>
                    <p className="text-sm text-ink">{LABELS[name]}</p>
                    {state.status !== 'ok' && <p className="text-2xs text-ink-3">{state.detail ?? 'starting'}</p>}
                  </div>
                </div>
                <span className="num font-mono text-xs text-ink-3">
                  {state.readyAt !== null ? `ready at ${(state.readyAt / 1000).toFixed(1)}s` : 'waiting'}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex items-center justify-between text-xs text-ink-3">
          <span>
            {readyCount} of {SERVICES.length} ready
          </span>
          <span className="num font-mono">{(elapsed / 1000).toFixed(0)}s elapsed</span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-raised">
          <div className="h-full rounded-full bg-signal transition-all duration-500" style={{ width: `${Math.max(4, (readyCount / SERVICES.length) * 100)}%` }} />
        </div>
      </div>
    </main>
  );
}
