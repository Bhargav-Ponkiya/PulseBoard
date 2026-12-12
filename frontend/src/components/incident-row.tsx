import { ChevronRight, GitCommit, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { ago, duration, sha7 } from '@/lib/format';
import type { IncidentSummary } from '@/lib/types';
import { SeverityTag, StatusPill } from './ui';

/** One incident in a list: what, where, how long, and what is known so far. */
export function IncidentRow({ incident, projectId }: { incident: IncidentSummary; projectId: string }) {
  return (
    <li>
      <Link
        href={`/app/${projectId}/incidents/${incident.id}`}
        className="group flex items-start gap-4 px-5 py-4 transition-colors hover:bg-raised/50 focus-visible:bg-raised/50"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={incident.status} />
            <SeverityTag severity={incident.severity} />
            <span className="font-mono text-2xs text-ink-3">{incident.service}</span>
          </div>
          <p className="mt-1.5 truncate text-sm font-medium text-ink">{incident.title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
            <span>
              {incident.status === 'resolved' ? `Lasted ${duration(incident.startedAt, incident.resolvedAt)}` : `Open for ${duration(incident.startedAt)}`} · started {ago(incident.startedAt)}
            </span>
            {incident.suppressedCount > 0 && <span>{incident.suppressedCount} duplicate alerts suppressed</span>}
            {incident.topSuspect && (
              <span className="inline-flex items-center gap-1">
                <GitCommit className="h-3.5 w-3.5" aria-hidden />
                <span className="font-mono">{sha7(incident.topSuspect.sha)}</span> by {incident.topSuspect.author}
              </span>
            )}
            {incident.rcaStatus === 'ready' && incident.rcaConfidence && (
              <span className="inline-flex items-center gap-1">
                <Sparkles className="h-3.5 w-3.5 text-signal" aria-hidden />
                Report ready ({incident.rcaConfidence} confidence)
              </span>
            )}
            {incident.rcaStatus === 'pending' && incident.status !== 'resolved' && <span>Report in progress</span>}
          </div>
        </div>
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </li>
  );
}
