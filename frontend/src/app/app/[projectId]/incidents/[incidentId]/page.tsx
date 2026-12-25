'use client';

import { ArrowLeft, CheckCircle2, ExternalLink, FileCode2, GitCommit, History, Loader2, RotateCw, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useProject } from '@/components/project-context';
import { Button, Card, CardHeader, ErrorState, Input, Notice, SeverityTag, Skeleton, StatusPill } from '@/components/ui';
import { useLiveEvent } from '@/components/use-live-event';
import { api, ApiError } from '@/lib/api';
import { ago, cn, count, dateTime, duration, ms, sha7 } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { IncidentDetail, RcaReport, SuspectCommit, TimelineEvent } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { useTitle } from '@/lib/use-title';

/** A clickable evidence reference (E1, C1, S1) that scrolls to its source. */
function Ref({ id }: { id: string }) {
  return (
    <a href={`#ref-${id}`} className="shrink-0 whitespace-nowrap rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-2xs text-ink-2 [overflow-wrap:normal] hover:border-signal hover:text-ink">
      {id}
    </a>
  );
}

/** Replaces "(E1, C1)" style mentions in AI text with clickable refs. */
function WithRefs({ text }: { text: string }) {
  const parts = text.split(/\b([ECS]\d{1,2})\b/g);
  return (
    <>
      {parts.map((part, i) => (/^[ECS]\d{1,2}$/.test(part) ? <Ref key={i} id={part} /> : <span key={i}>{part}</span>))}
    </>
  );
}

const confidenceStyle = {
  high: 'border-ok/40 bg-ok/10 text-ok',
  medium: 'border-warn/40 bg-warn/10 text-warn',
  low: 'border-line-strong bg-raised text-ink-2',
};

function RcaSection({ incident, onRetry, retrying, canRetry }: { incident: IncidentDetail; onRetry: () => void; retrying: boolean; canRetry: boolean }) {
  const rca: RcaReport | null = incident.rca;
  if (incident.rcaStatus === 'pending') {
    return (
      <Card className="border-signal/30">
        <div className="flex items-center gap-3 px-5 py-4">
          <Loader2 className="h-4 w-4 animate-spin text-signal" aria-hidden />
          <p className="text-sm text-ink-2">Writing the root-cause report. Evidence, suspect commits and similar incidents below are already complete.</p>
        </div>
        <div className="space-y-2 px-5 pb-5">
          <Skeleton className="w-3/4" />
          <Skeleton className="w-1/2" />
        </div>
      </Card>
    );
  }
  if (!rca) {
    return (
      <Notice tone="warn">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{incident.rcaError ?? 'No AI report for this incident. The evidence below is complete.'}</span>
          {canRetry && (
            <Button size="sm" onClick={onRetry} loading={retrying}>
              <RotateCw className="h-3.5 w-3.5" aria-hidden /> Retry report
            </Button>
          )}
        </div>
      </Notice>
    );
  }
  return (
    <Card className="overflow-hidden border-signal/25">
      <div className="border-b border-line bg-signal/[0.04] px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-signal" aria-hidden />
          <h2 className="font-display text-[15px] font-semibold">Root-cause report</h2>
          <span className={cn('rounded-full border px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide', confidenceStyle[rca.confidence])}>{rca.confidence} confidence</span>
        </div>
        {incident.rcaError && <p className="mt-2 text-xs text-ink-2">{incident.rcaError}</p>}
        <p className="mt-3 text-lg leading-snug text-ink">{rca.summary}</p>
      </div>
      <dl className="divide-y divide-line">
        <div className="grid gap-1.5 px-5 py-4 2xl:grid-cols-[150px_1fr] 2xl:gap-6">
          <dt className="eyebrow pt-0.5">Probable cause</dt>
          <dd className="text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
            <WithRefs text={rca.probableCause} />
          </dd>
        </div>
        <div className="grid gap-1.5 px-5 py-4 2xl:grid-cols-[150px_1fr] 2xl:gap-6">
          <dt className="eyebrow pt-0.5">Do this now</dt>
          <dd className="text-sm font-medium leading-relaxed text-ink [overflow-wrap:anywhere]">{rca.immediateFix}</dd>
        </div>
        {rca.citedEvidence.length > 0 && (
          <div className="grid gap-1.5 px-5 py-4 2xl:grid-cols-[150px_1fr] 2xl:gap-6">
            <dt className="eyebrow pt-0.5">Evidence cited</dt>
            <dd>
              <ul className="space-y-1.5">
                {rca.citedEvidence.map((c) => (
                  <li key={c.ref} className="flex items-start gap-2 text-sm text-ink-2 [overflow-wrap:anywhere]">
                    <Ref id={c.ref} />
                    <span>{c.why}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        <div className="grid gap-1.5 px-5 py-4 2xl:grid-cols-[150px_1fr] 2xl:gap-6">
          <dt className="eyebrow pt-0.5">Why this confidence</dt>
          <dd className="text-sm text-ink-2">{rca.confidenceReason}</dd>
        </div>
        {rca.followUps.length > 0 && (
          <div className="grid gap-1.5 px-5 py-4 2xl:grid-cols-[150px_1fr] 2xl:gap-6">
            <dt className="eyebrow pt-0.5">Follow-ups</dt>
            <dd>
              <ul className="list-disc space-y-1 pl-4 text-sm text-ink-2">
                {rca.followUps.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-2xs text-ink-3">
        <span>
          Generated by {incident.rcaModel ?? 'AI'}
          {incident.rcaLatencyMs != null && ` in ${ms(incident.rcaLatencyMs)}`}
          {incident.rcaGeneratedAt && ` · ${ago(incident.rcaGeneratedAt)}`}. AI output can be wrong; check the cited evidence.
        </span>
        {canRetry && (
          <button type="button" onClick={onRetry} disabled={retrying} className="inline-flex items-center gap-1 text-ink-2 hover:text-ink disabled:opacity-50">
            <RotateCw className="h-3 w-3" aria-hidden /> Regenerate
          </button>
        )}
      </div>
    </Card>
  );
}

function CommitCard({ commit, likely, inReport }: { commit: SuspectCommit; likely: boolean; inReport: boolean }) {
  return (
    <article id={`ref-${commit.ref}`} className={cn('scroll-mt-24 rounded-lg border p-4', likely ? 'border-warn/40 bg-warn/[0.03]' : 'border-line')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="shrink-0 whitespace-nowrap rounded border border-line-strong px-1.5 py-0.5 font-mono text-2xs text-ink-2 [overflow-wrap:normal]">{commit.ref}</span>
            <GitCommit className="h-4 w-4 text-ink-3" aria-hidden />
            {commit.url ? (
              <a href={commit.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-mono text-sm text-ink hover:underline">
                {sha7(commit.sha)} <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            ) : (
              <span className="font-mono text-sm text-ink">{sha7(commit.sha)}</span>
            )}
            {likely && <span className="text-2xs font-semibold uppercase tracking-wide text-warn">Likely cause</span>}
            {inReport && !likely && <span className="text-2xs font-semibold uppercase tracking-wide text-signal">Named in the report</span>}
          </div>
          <p className="mt-1.5 text-sm text-ink">{commit.message.split('\n')[0]}</p>
          <p className="mt-1 text-xs text-ink-3">
            {commit.author} · {commit.minutesBeforeIncident} min before the incident · {dateTime(commit.committedAt)}
          </p>
        </div>
        <div className="text-right">
          <p className="num font-display text-xl font-semibold">{commit.score.toFixed(2)}</p>
          <p className="text-2xs text-ink-3">match score</p>
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {commit.reasons.map((r) => (
          <li key={r} className="rounded-full bg-raised px-2 py-0.5 text-2xs text-ink-2">
            {r}
          </li>
        ))}
      </ul>
      {commit.files.length > 0 && (
        <ul className="mt-3 space-y-0.5 font-mono text-xs">
          {commit.files.slice(0, 6).map((f) => (
            <li key={f.filename} className="flex items-center gap-2 text-ink-2">
              <FileCode2 className="h-3.5 w-3.5 text-ink-3" aria-hidden />
              <span className="truncate">{f.filename}</span>
              {(f.additions > 0 || f.deletions > 0) && (
                <span className="num shrink-0">
                  <span className="text-ok">+{f.additions}</span> <span className="text-bad">−{f.deletions}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {commit.diffExcerpt && (
        <pre tabIndex={0} role="region" aria-label="Commit diff" className="scrollbar-thin mt-3 max-h-72 overflow-auto rounded-md border border-line bg-canvas p-3 text-xs leading-relaxed">
          {commit.diffExcerpt.split('\n').map((line, i) => (
            <div key={i} className={cn(line.startsWith('+') && !line.startsWith('+++') ? 'text-ok' : line.startsWith('-') && !line.startsWith('---') ? 'text-bad' : line.startsWith('@@') ? 'text-info' : 'text-ink-3')}>
              {line || ' '}
            </div>
          ))}
        </pre>
      )}
    </article>
  );
}

const timelineDot: Partial<Record<TimelineEvent['type'], string>> = {
  opened: 'bg-bad',
  resolved: 'bg-ok',
  acknowledged: 'bg-warn',
  rca_ready: 'bg-signal',
  rca_failed: 'bg-warn',
  note: 'bg-info',
};

function Timeline({ incident, canWrite, onNote }: { incident: IncidentDetail; canWrite: boolean; onNote: (text: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const events = [...incident.timeline].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const start = new Date(incident.startedAt).getTime();
  return (
    <Card>
      <CardHeader title="Timeline" description="Offsets from the moment the incident opened" />
      <ol className="px-5 py-4">
        {events.map((e, i) => (
          <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < events.length - 1 && <span className="absolute left-[3.5px] top-3 h-full w-px bg-line" aria-hidden />}
            <span className={cn('relative mt-1.5 h-2 w-2 shrink-0 rounded-full', timelineDot[e.type] ?? 'bg-ink-3')} aria-hidden />
            <div className="min-w-0">
              <p className="text-sm text-ink">{e.message}</p>
              <p className="num mt-0.5 font-mono text-2xs text-ink-3">
                +{duration(new Date(start).toISOString(), e.createdAt)} · {e.actor}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {canWrite && (
        <form
          className="flex gap-2 border-t border-line px-5 py-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (!note.trim()) return;
            setSaving(true);
            try {
              await onNote(note.trim());
              setNote('');
            } finally {
              setSaving(false);
            }
          }}
        >
          <label htmlFor="note" className="sr-only">
            Add a note
          </label>
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (what you tried, what you found)" maxLength={500} className="h-9" />
          <Button size="md" type="submit" loading={saving} disabled={!note.trim()}>
            Add
          </Button>
        </form>
      )}
    </Card>
  );
}

function Section({ title, description, children, empty }: { title: string; description?: string; children: ReactNode; empty?: string | false }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <div className="p-5 [overflow-wrap:anywhere]">{empty ? <p className="text-sm text-ink-3">{empty}</p> : children}</div>
    </Card>
  );
}

export default function IncidentPage() {
  const { project, region } = useProject();
  const { incidentId } = useParams<{ incidentId: string }>();
  const user = useSession((s) => s.user);
  const { data: incident, error, reload } = useApi<IncidentDetail>(`/projects/${project.id}/incidents/${incidentId}`);
  useTitle(incident?.title);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useLiveEvent((event) => {
    if ((event.type === 'INCIDENT_UPDATED' || event.type === 'INCIDENT_RESOLVED') && event.incidentId === incidentId) void reload();
    if (event.type === 'ALERT_SUPPRESSED' && event.incidentId === incidentId) void reload();
  });

  const act = async (name: string, path: string, body?: unknown): Promise<void> => {
    setBusy(name);
    setActionError(null);
    try {
      await api(`/projects/${project.id}/incidents/${incidentId}${path}`, { method: 'POST', body });
      await reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'The action failed.');
    } finally {
      setBusy(null);
    }
  };

  if (error && !incident) return <ErrorState message={error.status === 404 ? 'This incident does not exist.' : error.message} onRetry={error.status === 404 ? undefined : reload} />;
  if (!incident) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const canWrite = !user?.isDemo;
  // Incidents from before "likely" was stored always named their first suspect.
  const likely = incident.suspectCommits.find((c) => c.likely ?? c.ref === 'C1');
  const inReport = incident.suspectCommits.find((c) => c.sha === incident.rca?.suspectCommitSha);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/app/${project.id}/incidents`} className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Incidents
        </Link>
        <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={incident.status} />
              <SeverityTag severity={incident.severity} />
              <span className="font-mono text-xs text-ink-3">{incident.service}</span>
            </div>
            <h1 className="mt-2 break-words font-display text-xl font-semibold leading-snug tracking-tight sm:text-2xl">{incident.title}</h1>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs">
              <div>
                <dt className="text-ink-3">Started</dt>
                <dd className="text-ink-2">{dateTime(incident.startedAt)}</dd>
              </div>
              <div>
                <dt className="text-ink-3">{incident.status === 'resolved' ? 'Lasted' : 'Open for'}</dt>
                <dd className="num text-ink-2">{duration(incident.startedAt, incident.resolvedAt)}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Errors</dt>
                <dd className="num text-ink-2">{count(incident.errorCount)}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Alerts</dt>
                <dd className="num text-ink-2">1 raised · {incident.suppressedCount} suppressed</dd>
              </div>
            </dl>
          </div>
          {canWrite && incident.status !== 'resolved' && (
            <div className="flex shrink-0 gap-2">
              {incident.status === 'open' && (
                <Button onClick={() => act('ack', '/acknowledge')} loading={busy === 'ack'}>
                  Acknowledge
                </Button>
              )}
              <Button variant="primary" onClick={() => act('resolve', '/resolve')} loading={busy === 'resolve'}>
                <CheckCircle2 className="h-4 w-4" aria-hidden /> Resolve
              </Button>
            </div>
          )}
        </div>
        {actionError && <Notice tone="bad" className="mt-4">{actionError}</Notice>}
        {!canWrite && incident.status !== 'resolved' && (
          <p className="mt-3 text-xs text-ink-3">The demo is read-only: acknowledging and resolving are available in your own workspace. Demo incidents close on the next simulation.</p>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <RcaSection incident={incident} onRetry={() => act('rca', '/rca')} retrying={busy === 'rca'} canRetry={incident.rcaStatus !== 'pending' && region?.live !== false} />

          <Section title="Suspect commits" description="Recent commits, ranked by the stack trace, names in the error, and timing" empty={incident.suspectCommits.length === 0 && 'No commit from the 48 hours before the incident could have caused it. If you expected some, check the GitHub webhook in settings.'}>
            <div className="space-y-3">
              {!likely && (
                <Notice tone="info">
                  <strong className="font-semibold text-ink">No likely culprit.</strong>{' '}
                  {inReport
                    ? `The ranking has too little evidence against any commit, but the AI report names ${inReport.ref}. Read its diff before you act on it.`
                    : 'No recent commit has enough evidence against it, so look outside the code first: a provider, the host, a key, or the input. The closest commits are listed below.'}
                </Notice>
              )}
              {incident.suspectCommits.map((c) => (
                <CommitCard key={c.sha} commit={c} likely={c === likely} inReport={c === inReport} />
              ))}
            </div>
          </Section>

          <Section title="Error evidence" description="Error groups from the 15 minutes around the incident" empty={incident.evidence.length === 0 && (incident.source === 'monitor' ? 'This incident came from a failed check, not from logs.' : 'No error logs captured.')}>
            <div className="space-y-3">
              {incident.evidence.map((e) => (
                <article key={e.ref} id={`ref-${e.ref}`} className="scroll-mt-24 rounded-lg border border-line">
                  <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 whitespace-nowrap rounded border border-line-strong px-1.5 py-0.5 font-mono text-2xs text-ink-2 [overflow-wrap:normal]">{e.ref}</span>
                        <span className="font-mono text-2xs text-ink-3">{e.service}</span>
                      </div>
                      <p className="mt-1.5 break-words font-mono text-xs text-ink">{e.message}</p>
                    </div>
                    <div className="text-right">
                      <p className="num font-display text-xl font-semibold text-bad">{count(e.count)}</p>
                      <p className="text-2xs text-ink-3">occurrences</p>
                    </div>
                  </div>
                  {e.stack && (
                    <pre tabIndex={0} role="region" aria-label="Stack trace" className="scrollbar-thin max-h-56 overflow-auto border-t border-line bg-canvas px-4 py-3 text-xs leading-relaxed text-ink-3">{e.stack}</pre>
                  )}
                </article>
              ))}
            </div>
          </Section>

          <Section title="Similar past incidents" description="Same error signature, or semantically close error text (vector search)" empty={incident.similarIncidents.length === 0 && 'Nothing similar in this project yet. Resolved incidents are kept for future matches.'}>
            <ul className="space-y-3">
              {incident.similarIncidents.map((s) => (
                <li key={s.ref} id={`ref-${s.ref}`} className="scroll-mt-24 rounded-lg border border-line px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="shrink-0 whitespace-nowrap rounded border border-line-strong px-1.5 py-0.5 font-mono text-2xs text-ink-2 [overflow-wrap:normal]">{s.ref}</span>
                        <History className="h-3.5 w-3.5 text-ink-3" aria-hidden />
                        <span className="text-2xs text-ink-3">
                          {s.method === 'exact_signature' ? 'same error signature' : s.method === 'atlas_vector_search' ? 'Atlas vector search' : 'cosine similarity'} · {dateTime(s.occurredAt)}
                        </span>
                      </div>
                      {s.incidentId ? (
                        <Link href={`/app/${project.id}/incidents/${s.incidentId}`} className="mt-1.5 block text-sm text-ink hover:underline">
                          {s.title}
                        </Link>
                      ) : (
                        <p className="mt-1.5 text-sm text-ink">{s.title}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="num font-display text-xl font-semibold">{Math.round(s.similarity * 100)}%</p>
                      <p className="text-2xs text-ink-3">similar</p>
                    </div>
                  </div>
                  {s.resolution && (
                    <p className="mt-2 rounded-md bg-raised/60 px-3 py-2 text-xs leading-relaxed text-ink-2">
                      <span className="text-ink-3">How it was resolved: </span>
                      {s.resolution}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <div className="space-y-6 xl:sticky xl:top-6 xl:self-start">
          <Timeline incident={incident} canWrite={canWrite} onNote={(text) => act('note', '/notes', { message: text })} />
          <Card>
            <CardHeader title="Details" />
            <dl className="space-y-3 px-5 py-4 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-3">Source</dt>
                <dd className="text-ink-2">{incident.source === 'monitor' ? 'Failed check' : 'Error-rate rule'}</dd>
              </div>
              {incident.correlationId && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-3">Correlation ID</dt>
                  <dd className="truncate font-mono text-ink-2" title={incident.correlationId}>
                    {incident.correlationId.slice(0, 13)}…
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-ink-3">Notified</dt>
                <dd className="text-ink-2">{incident.notifiedAt ? ago(incident.notifiedAt) : 'no channels'}</dd>
              </div>
              {incident.resolvedReason && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-3">Resolved by</dt>
                  <dd className="text-ink-2">{incident.resolvedReason.replace('_', ' ')}</dd>
                </div>
              )}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
