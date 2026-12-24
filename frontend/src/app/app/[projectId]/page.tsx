'use client';

import { AlertOctagon, ArrowRight, CheckCircle2, ScrollText } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '@/components/app-shell';
import { IncidentRow } from '@/components/incident-row';
import { LogStream } from '@/components/log-stream';
import { useProject } from '@/components/project-context';
import { SimulationPanel } from '@/components/simulation-panel';
import { Card, CardHeader, EmptyState, ErrorState, HealthBadge, Skeleton } from '@/components/ui';
import { useLiveEvent } from '@/components/use-live-event';
import { cn, count } from '@/lib/format';
import type { LogLine, Overview, Page } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const MAX_TAIL = 80;

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="px-5 py-4">
      <p className="eyebrow">{label}</p>
      <p className="num mt-1.5 font-display text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs text-ink-3">{hint}</p>
    </div>
  );
}

export default function OverviewPage() {
  const { project } = useProject();
  const overview = useApi<Overview>(`/projects/${project.id}/overview`, { refreshMs: 30_000 });
  const initialLogs = useApi<Page<LogLine> & { services: string[] }>(`/projects/${project.id}/logs?limit=40`);
  const [tail, setTail] = useState<LogLine[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (initialLogs.data) setTail(initialLogs.data.items);
  }, [initialLogs.data]);

  // Throttled, not debounced: a debounce would never fire while errors keep
  // coming, which is exactly when the health summary has to be right.
  const scheduleReload = (): void => {
    if (reloadTimer.current) return;
    reloadTimer.current = setTimeout(() => {
      reloadTimer.current = undefined;
      void overview.reload();
    }, 800);
  };
  useEffect(() => () => clearTimeout(reloadTimer.current), []);

  useLiveEvent((event) => {
    if (event.type === 'LOGS') {
      setTail((prev) => [...[...event.logs].reverse(), ...prev].slice(0, MAX_TAIL));
      setFresh(new Set(event.logs.map((l) => l.id)));
      if (event.logs.some((l) => l.level === 'error' || l.level === 'fatal')) scheduleReload();
    }
    if (event.type.startsWith('INCIDENT') || event.type === 'ALERT_SUPPRESSED' || event.type === 'METRIC') scheduleReload();
  });

  const data = overview.data;
  const active = data?.activeIncidents ?? [];
  /** One-line summary that matches the most severe state on the page. */
  const headline = useMemo((): { text: string; tone: 'bad' | 'warn' | 'ok' | 'muted' } => {
    if (!data) return { text: '', tone: 'muted' };
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    if (active.length > 0) return { text: `${plural(active.length, 'active incident')}`, tone: 'bad' };
    if (data.services.length === 0) return { text: 'Waiting for the first logs or checks', tone: 'muted' };
    const down = data.services.filter((s) => s.health === 'down').length;
    if (down > 0) return { text: `${plural(down, 'service')} down`, tone: 'bad' };
    const degraded = data.services.filter((s) => s.health === 'degraded').length;
    if (degraded > 0) return { text: `Errors on ${plural(degraded, 'service')}, below the incident threshold`, tone: 'warn' };
    return { text: 'All services operating normally', tone: 'ok' };
  }, [data, active.length]);

  return (
    <>
      <PageHeader
        title={project.name}
        description={
          data ? (
            <span
              className={cn(
                'inline-flex items-center gap-2',
                headline.tone === 'bad' ? 'text-bad' : headline.tone === 'warn' ? 'text-warn' : 'text-ink-2',
              )}
            >
              {headline.tone === 'bad' || headline.tone === 'warn' ? (
                <AlertOctagon className="h-4 w-4" aria-hidden />
              ) : headline.tone === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 text-ok" aria-hidden />
              ) : null}
              {headline.text}
            </span>
          ) : (
            <Skeleton className="w-56" />
          )
        }
      />

      <div className="space-y-6">
        <SimulationPanel />

        {overview.error && !data ? (
          <Card>
            <ErrorState message={overview.error.message} onRetry={overview.reload} />
          </Card>
        ) : (
          <>
            {/* 1. Health */}
            <Card>
              <CardHeader title="Service health" description="From the last 15 minutes of logs and the latest checks" />
              {!data ? (
                <div className="grid gap-px bg-line sm:grid-cols-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="space-y-2 bg-surface px-5 py-4">
                      <Skeleton className="w-24" />
                      <Skeleton className="w-16" />
                    </div>
                  ))}
                </div>
              ) : data.services.length === 0 ? (
                <EmptyState title="No services yet" action={<Link className="text-sm text-signal hover:underline" href={`/app/${project.id}/settings`}>Send your first logs</Link>}>
                  Services appear here when logs arrive or a monitor runs.
                </EmptyState>
              ) : (
                <ul className="grid gap-px overflow-hidden rounded-b-xl bg-surface sm:grid-cols-2 lg:grid-cols-3">
                  {data.services.map((service) => (
                    <li key={service.name} className="px-5 py-4 ring-1 ring-line">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate font-mono text-sm text-ink">{service.name}</p>
                        <HealthBadge health={service.health} />
                      </div>
                      <p className="num mt-2 text-xs text-ink-3">
                        {count(service.logs15m)} logs · <span className={service.errors15m > 0 ? 'text-bad' : undefined}>{count(service.errors15m)} errors</span>
                        {service.monitors.length > 0 && ` · ${service.monitors.length} monitor${service.monitors.length > 1 ? 's' : ''}`}
                      </p>
                      {service.activeIncidentId && (
                        <Link href={`/app/${project.id}/incidents/${service.activeIncidentId}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-bad hover:underline">
                          View incident <ArrowRight className="h-3 w-3" aria-hidden />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* 2. Active incidents */}
            <Card>
              <CardHeader
                title="Active incidents"
                action={
                  <Link href={`/app/${project.id}/incidents`} className="text-xs text-ink-2 hover:text-ink">
                    All incidents
                  </Link>
                }
              />
              {!data ? (
                <div className="space-y-2 px-5 py-4">
                  <Skeleton className="w-2/3" />
                  <Skeleton className="w-1/3" />
                </div>
              ) : active.length === 0 ? (
                <EmptyState icon={<CheckCircle2 className="h-5 w-5 text-ok" />} title="No active incidents">
                  {project.isDemo ? 'Run the simulation above to open one.' : 'Incidents open when errors cross your threshold or a monitor fails twice in a row.'}
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {active.map((incident) => (
                    <IncidentRow key={incident.id} incident={incident} projectId={project.id} />
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}

        {/* 3. Live logs + numbers */}
        <div className="grid gap-6 xl:grid-cols-[1fr_280px]">
          <Card className="min-w-0">
            <CardHeader
              title="Live logs"
              description="Newest first, streamed as they are ingested"
              action={
                <Link href={`/app/${project.id}/logs`} className="text-xs text-ink-2 hover:text-ink">
                  Search logs
                </Link>
              }
            />
            {initialLogs.error ? (
              <ErrorState message={initialLogs.error.message} onRetry={initialLogs.reload} />
            ) : !initialLogs.data ? (
              <div className="space-y-2 px-5 py-4">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="w-full" />
                ))}
              </div>
            ) : tail.length === 0 ? (
              <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No logs yet">
                Logs appear here within a second of being sent.
              </EmptyState>
            ) : (
              <LogStream logs={tail} highlight={fresh} className="h-[340px]" />
            )}
          </Card>
          <Card className="grid grid-cols-2 divide-line xl:grid-cols-1 xl:divide-y [&>*:nth-child(odd)]:border-r [&>*:nth-child(odd)]:border-line xl:[&>*:nth-child(odd)]:border-r-0">
            <Stat label="Logs · 24 h" value={data ? count(data.last24h.logs) : '–'} hint={data ? `${count(data.last24h.errors)} errors` : ' '} />
            <Stat label="Incidents · 7 d" value={data ? String(data.last7d.incidents) : '–'} hint={data ? `${data.last7d.resolved} resolved` : ' '} />
            <Stat
              label="Mean time to resolve"
              value={data?.last7d.meanTimeToResolveMinutes != null ? `${data.last7d.meanTimeToResolveMinutes} min` : '–'}
              hint="resolved incidents, last 7 days"
            />
            <Stat label="Alert rule" value={`${project.alertErrorThreshold} / ${project.alertWindowSeconds}s`} hint="errors per window, per service" />
          </Card>
        </div>
      </div>
    </>
  );
}
