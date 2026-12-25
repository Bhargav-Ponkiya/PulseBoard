'use client';

import { Pause, Play, ScrollText, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/app-shell';
import { LogStream, levelStyles } from '@/components/log-stream';
import { useProject } from '@/components/project-context';
import { Button, Card, CardHeader, EmptyState, ErrorState, Input, Notice, Skeleton } from '@/components/ui';
import { useLiveEvent } from '@/components/use-live-event';
import { api, ApiError } from '@/lib/api';
import { ago, cn, count, dateTime } from '@/lib/format';
import type { ErrorGroup, LogLevel, LogLine, Page } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const LEVELS: Array<LogLevel | ''> = ['', 'debug', 'info', 'warn', 'error', 'fatal'];
type Tab = 'stream' | 'errors' | 'semantic';

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function selectClass(): string {
  return 'h-10 rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink focus:border-signal/70 focus:outline-none';
}

function StreamTab({ projectId }: { projectId: string }) {
  const [service, setService] = useState('');
  const [level, setLevel] = useState<LogLevel | ''>('');
  const [q, setQ] = useState('');
  const query = useDebounced(q, 350);
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<LogLine | null>(null);
  const params = new URLSearchParams({ limit: '100' });
  if (service) params.set('service', service);
  if (level) params.set('level', level);
  if (query) params.set('q', query);
  const path = `/projects/${projectId}/logs?${params.toString()}`;
  const { data, error, reload, setData } = useApi<Page<LogLine> & { services: string[] }>(path);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  useLiveEvent((event) => {
    if (event.type !== 'LOGS' || paused) return;
    const matching = event.logs.filter(
      (l) => (!service || l.service === service) && (!level || l.level === level) && (!query || l.message.toLowerCase().includes(query.toLowerCase())),
    );
    if (matching.length === 0) return;
    setFresh(new Set(matching.map((l) => l.id)));
    setData((current) => (current ? { ...current, items: [...[...matching].reverse(), ...current.items].slice(0, 500) } : current));
  });

  const loadMore = async (): Promise<void> => {
    if (!data?.nextCursor) return;
    setLoadingMore(true);
    try {
      const next = await api<Page<LogLine>>(`${path}&before=${encodeURIComponent(data.nextCursor)}`);
      setData((c) => (c ? { ...c, items: [...c.items, ...next.items], nextCursor: next.nextCursor } : c));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <>
      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <label htmlFor="log-q" className="sr-only">
            Search log messages
          </label>
          <Input id="log-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" className="pl-9" />
        </div>
        <label className="sr-only" htmlFor="log-service">
          Service
        </label>
        <select id="log-service" value={service} onChange={(e) => setService(e.target.value)} className={selectClass()}>
          <option value="">All services</option>
          {data?.services.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="log-level">
          Level
        </label>
        <select id="log-level" value={level} onChange={(e) => setLevel(e.target.value as LogLevel | '')} className={selectClass()}>
          {LEVELS.map((l) => (
            <option key={l || 'all'} value={l}>
              {l ? l.toUpperCase() : 'All levels'}
            </option>
          ))}
        </select>
        <Button onClick={() => setPaused((p) => !p)} aria-pressed={paused} className="h-10">
          {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
          {paused ? 'Resume live' : 'Pause live'}
        </Button>
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 overflow-hidden">
          {error && !data ? (
            <ErrorState message={error.message} onRetry={reload} />
          ) : !data ? (
            <div className="space-y-2 p-5">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No matching logs">
              {service || level || query ? 'Try fewer filters.' : 'Send logs with the ingestion API (see Settings).'}
            </EmptyState>
          ) : (
            <>
              <LogStream logs={data.items} highlight={fresh} onSelect={setSelected} className="max-h-[65vh]" />
              {data.nextCursor && (
                <div className="border-t border-line px-4 py-2 text-center">
                  <Button size="sm" variant="ghost" onClick={loadMore} loading={loadingMore}>
                    Load older logs
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
        <Card className="self-start xl:sticky xl:top-6">
          <CardHeader
            title="Log detail"
            action={
              selected && (
                <button type="button" onClick={() => setSelected(null)} className="rounded p-1 text-ink-3 hover:text-ink" aria-label="Close log detail">
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )
            }
          />
          {selected ? (
            <dl className="space-y-3 p-5 text-xs">
              <div>
                <dt className="text-ink-3">Time</dt>
                <dd className="text-ink-2">{dateTime(selected.timestamp)}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Service · level</dt>
                <dd className="font-mono text-ink-2">
                  {selected.service} · <span className={levelStyles[selected.level]}>{selected.level}</span>
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">Message</dt>
                <dd className="break-words font-mono text-ink">{selected.message}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Error signature</dt>
                <dd className="font-mono text-ink-2">{selected.fingerprint}</dd>
              </div>
              {selected.metadata && Object.keys(selected.metadata).length > 0 && (
                <div>
                  <dt className="text-ink-3">Metadata</dt>
                  <dd>
                    <pre tabIndex={0} role="region" aria-label="Log metadata" className="scrollbar-thin mt-1 max-h-72 overflow-auto rounded-md border border-line bg-canvas p-3 text-ink-2">{JSON.stringify(selected.metadata, null, 2)}</pre>
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="p-5 text-sm text-ink-3">Select a line to see its metadata and error signature.</p>
          )}
        </Card>
      </div>
    </>
  );
}

function ErrorsTab({ projectId }: { projectId: string }) {
  const { data, error, reload } = useApi<ErrorGroup[]>(`/projects/${projectId}/logs/errors`);
  return (
    <Card>
      <CardHeader title="Error signatures" description="Errors grouped by normalised message: numbers, IDs and URLs are ignored, file locations are kept." />
      {error && !data ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data ? (
        <div className="space-y-3 p-5">
          <Skeleton />
          <Skeleton className="w-2/3" />
        </div>
      ) : data.length === 0 ? (
        <EmptyState title="No errors recorded">Error logs are grouped here automatically.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {data.map((g) => (
            <li key={g.fingerprint} className="flex items-start justify-between gap-4 px-5 py-3">
              <div className="min-w-0">
                <p className="break-words font-mono text-xs text-ink">{g.sampleMessage}</p>
                <p className="mt-1 text-2xs text-ink-3">
                  <span className="font-mono">{g.service}</span> · first seen {ago(g.firstSeen)} · last seen {ago(g.lastSeen)}
                  {g.incidents > 0 && ` · ${g.incidents} incident${g.incidents > 1 ? 's' : ''}`}
                </p>
              </div>
              <span className="num shrink-0 font-display text-lg font-semibold text-bad">{count(g.occurrences)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SemanticTab({ projectId }: { projectId: string }) {
  const { region } = useProject();
  const [q, setQ] = useState('');
  const [result, setResult] = useState<{ method: string; matches: ErrorGroup[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="Search errors by meaning" description="Paste an error or describe it in words; matches come from vector search over error signatures." />
      <form
        className="flex flex-col gap-2 p-5 sm:flex-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (q.trim().length < 3) return;
          setLoading(true);
          setError(null);
          try {
            setResult(await api(`/projects/${projectId}/logs/similar?q=${encodeURIComponent(q.trim())}`));
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Search failed.');
          } finally {
            setLoading(false);
          }
        }}
      >
        <label htmlFor="semantic-q" className="sr-only">
          Error text
        </label>
        <Input id="semantic-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. price is undefined during checkout" maxLength={500} />
        <Button type="submit" variant="primary" loading={loading} disabled={region?.live === false} className="h-10">
          {!loading && <Sparkles className="h-4 w-4" aria-hidden />} Search
        </Button>
      </form>
      {region?.live === false && <Notice className="mx-5 mb-5">Search by meaning needs AI, which is off for you. The text filter on the log stream works as usual.</Notice>}
      {error && <Notice tone="warn" className="mx-5 mb-5">{error}</Notice>}
      {result &&
        (result.matches.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-ink-3">No error signatures with at least 50% similarity.</p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {result.matches.map((m) => (
              <li key={m.fingerprint} className="flex items-start justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <p className="break-words font-mono text-xs text-ink">{m.sampleMessage}</p>
                  <p className="mt-1 font-mono text-2xs text-ink-3">{m.service}</p>
                </div>
                <span className="num shrink-0 font-display text-lg font-semibold">{Math.round((m.similarity ?? 0) * 100)}%</span>
              </li>
            ))}
          </ul>
        ))}
      {result && <p className="border-t border-line px-5 py-2 text-2xs text-ink-3">Method: {result.method === 'atlas_vector_search' ? 'Atlas vector search' : 'in-process cosine similarity'}</p>}
    </Card>
  );
}

export default function LogsPage() {
  const { project } = useProject();
  const [tab, setTab] = useState<Tab>('stream');
  const tabs: Array<{ value: Tab; label: string }> = [
    { value: 'stream', label: 'Stream' },
    { value: 'errors', label: 'Error signatures' },
    { value: 'semantic', label: 'Search by meaning' },
  ];
  return (
    <>
      <PageHeader title="Logs" description="Kept for 14 days. Error lines are grouped into signatures that feed incident matching." />
      <div role="tablist" aria-label="Log views" className="mb-4 inline-flex rounded-lg border border-line bg-surface p-1">
        {tabs.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', tab === t.value ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'stream' && <StreamTab projectId={project.id} />}
      {tab === 'errors' && <ErrorsTab projectId={project.id} />}
      {tab === 'semantic' && <SemanticTab projectId={project.id} />}
    </>
  );
}
