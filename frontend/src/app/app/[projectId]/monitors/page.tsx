'use client';

import { Activity, Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/app-shell';
import { LatencyChart } from '@/components/latency-chart';
import { useProject } from '@/components/project-context';
import { Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, MonitorStatusDot, Notice, Skeleton } from '@/components/ui';
import { useLiveEvent } from '@/components/use-live-event';
import { api, ApiError } from '@/lib/api';
import { ago, ms } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { MonitorView } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const INTERVALS = [
  { value: 60, label: 'Every minute' },
  { value: 120, label: 'Every 2 minutes' },
  { value: 300, label: 'Every 5 minutes' },
  { value: 600, label: 'Every 10 minutes' },
  { value: 900, label: 'Every 15 minutes' },
  { value: 1800, label: 'Every 30 minutes' },
  { value: 3600, label: 'Every hour' },
];

function AddMonitor({ projectId, onCreated }: { projectId: string; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('https://');
  const [service, setService] = useState('');
  const [interval, setIntervalValue] = useState(300);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="Add a monitor" description="An HTTP check from the poller. Two failures in a row open an incident; the first success resolves it." />
      <form
        className="grid gap-4 p-5 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setError(null);
          try {
            await api(`/projects/${projectId}/monitors`, { method: 'POST', body: { name, url, intervalSeconds: interval, ...(service ? { service } : {}) } });
            setName('');
            setUrl('https://');
            setService('');
            onCreated();
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Could not create the monitor.');
          } finally {
            setSaving(false);
          }
        }}
      >
        <Field label="Name" htmlFor="m-name">
          <Input id="m-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout API" maxLength={100} />
        </Field>
        <Field label="URL" htmlFor="m-url" hint="Public http(s) URL. Private and internal addresses are refused.">
          <Input id="m-url" required type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label="Service" htmlFor="m-service" hint="Links the check to the same service name your logs use. Optional.">
          <Input id="m-service" value={service} onChange={(e) => setService(e.target.value)} placeholder="checkout-api" pattern="[\w.\-]{1,100}" />
        </Field>
        <Field label="Interval" htmlFor="m-interval">
          <select id="m-interval" value={interval} onChange={(e) => setIntervalValue(Number(e.target.value))} className="h-10 w-full rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink focus:border-signal/70 focus:outline-none">
            {INTERVALS.map((i) => (
              <option key={i.value} value={i.value}>
                {i.label}
              </option>
            ))}
          </select>
        </Field>
        {error && (
          <Notice tone="bad" className="sm:col-span-2">
            {error}
          </Notice>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" loading={saving}>
            {!saving && <Plus className="h-4 w-4" aria-hidden />} Add monitor
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function MonitorsPage() {
  const { project } = useProject();
  const readOnly = useSession((s) => Boolean(s.user?.isDemo));
  const { data, error, reload } = useApi<MonitorView[]>(`/projects/${project.id}/monitors`, { refreshMs: 60_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useLiveEvent((event) => {
    if (event.type === 'METRIC') void reload();
  });

  const act = async (id: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(id);
    setActionError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'The action failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title="Monitors" description="Uptime and latency over the last 24 hours, measured by the poller service." />
      <div className="space-y-6">
        {actionError && <Notice tone="bad">{actionError}</Notice>}
        <Card>
          {error && !data ? (
            <ErrorState message={error.message} onRetry={reload} />
          ) : !data ? (
            <div className="space-y-3 p-5">
              <Skeleton className="w-1/3" />
              <Skeleton className="h-20" />
            </div>
          ) : data.length === 0 ? (
            <EmptyState icon={<Activity className="h-5 w-5" />} title="No monitors yet">
              Add an HTTP check below to watch an endpoint.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {data.map((m) => (
                <li key={m.id} className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] lg:items-center">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <MonitorStatusDot status={m.isActive ? m.currentStatus : 'PAUSED'} />
                      <p className="truncate text-sm font-medium text-ink">{m.name}</p>
                      {!m.isActive && <span className="text-2xs uppercase text-ink-3">paused</span>}
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-ink-3" title={m.url}>
                      {m.url}
                    </p>
                    <p className="num mt-2 text-xs text-ink-2">
                      {m.stats.uptimePercent != null ? `${m.stats.uptimePercent}% uptime` : 'no checks yet'} · p50 {ms(m.stats.p50LatencyMs)} · p95 {ms(m.stats.p95LatencyMs)} · {m.stats.checks} checks · last {ago(m.stats.lastCheckedAt)}
                    </p>
                  </div>
                  <div>{m.stats.series.length > 1 ? <LatencyChart series={m.stats.series} /> : <p className="text-xs text-ink-3">The chart appears after a few checks.</p>}</div>
                  {!readOnly && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" aria-label={`Check ${m.name} now`} title="Check now" loading={busy === `check-${m.id}`} onClick={() => act(`check-${m.id}`, () => api(`/projects/${project.id}/monitors/${m.id}/check`, { method: 'POST' }))}>
                        {busy !== `check-${m.id}` && <RefreshCw className="h-4 w-4" aria-hidden />}
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={m.isActive ? `Pause ${m.name}` : `Resume ${m.name}`} title={m.isActive ? 'Pause' : 'Resume'} onClick={() => act(`toggle-${m.id}`, () => api(`/projects/${project.id}/monitors/${m.id}`, { method: 'PATCH', body: { isActive: !m.isActive } }))}>
                        {m.isActive ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${m.name}`}
                        title="Delete"
                        onClick={() => {
                          if (window.confirm(`Delete the monitor "${m.name}"? Its check history is kept until it expires.`)) void act(`del-${m.id}`, () => api(`/projects/${project.id}/monitors/${m.id}`, { method: 'DELETE' }));
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-bad" aria-hidden />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        {!readOnly && <AddMonitor projectId={project.id} onCreated={reload} />}
      </div>
    </>
  );
}
