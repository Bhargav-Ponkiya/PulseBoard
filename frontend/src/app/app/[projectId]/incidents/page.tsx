'use client';

import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/app-shell';
import { IncidentRow } from '@/components/incident-row';
import { useProject } from '@/components/project-context';
import { Button, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { useLiveEvent } from '@/components/use-live-event';
import { api } from '@/lib/api';
import { cn } from '@/lib/format';
import type { IncidentSummary, Page } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const FILTERS = [
  { value: 'active', label: 'Active' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'All' },
] as const;

export default function IncidentsPage() {
  const { project } = useProject();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all');
  const path = `/projects/${project.id}/incidents?status=${filter}&limit=25`;
  const { data, error, reload, setData } = useApi<Page<IncidentSummary>>(path);
  const [loadingMore, setLoadingMore] = useState(false);

  useLiveEvent((event) => {
    if (event.type.startsWith('INCIDENT')) void reload();
  });

  const loadMore = async (): Promise<void> => {
    if (!data?.nextCursor) return;
    setLoadingMore(true);
    try {
      const next = await api<Page<IncidentSummary>>(`${path}&before=${encodeURIComponent(data.nextCursor)}`);
      setData((current) => (current ? { items: [...current.items, ...next.items], nextCursor: next.nextCursor } : next));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <>
      <PageHeader title="Incidents" description="Each incident groups an error spike or failed check with its evidence, suspect commits and report." />
      <div role="tablist" aria-label="Filter incidents" className="mb-4 inline-flex rounded-lg border border-line bg-surface p-1">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            role="tab"
            aria-selected={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', filter === f.value ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink')}
          >
            {f.label}
          </button>
        ))}
      </div>
      <Card>
        {error && !data ? (
          <ErrorState message={error.message} onRetry={reload} />
        ) : !data ? (
          <div className="space-y-4 px-5 py-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="w-24" />
                <Skeleton className="w-2/3" />
              </div>
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="h-5 w-5 text-ok" />} title={filter === 'active' ? 'No active incidents' : 'No incidents yet'}>
            {project.isDemo ? 'Run the simulation on the overview page to open one.' : 'Incidents open when errors cross your alert rule or a monitor fails.'}
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {data.items.map((incident) => (
                <IncidentRow key={incident.id} incident={incident} projectId={project.id} />
              ))}
            </ul>
            {data.nextCursor && (
              <div className="border-t border-line px-5 py-3 text-center">
                <Button size="sm" variant="ghost" onClick={loadMore} loading={loadingMore}>
                  Load older incidents
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
