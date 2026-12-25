'use client';

import { ArrowRight, Check, Circle, Loader2, Play, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/format';
import type { LiveEvent, SimulationTicket } from '@/lib/types';
import { useProject } from './project-context';
import { Button, Card, Notice } from './ui';
import { useLiveEvent } from './use-live-event';

type StepKey = 'commit' | 'errors' | 'alert' | 'suppressed' | 'evidence' | 'commits' | 'similar' | 'rca';

interface Step {
  key: StepKey;
  label: string;
  detail: (run: RunState, aiOff: boolean) => string;
}

interface RunState {
  ticket: SimulationTicket;
  startedAt: number;
  marks: Partial<Record<StepKey, number>>;
  errors: number;
  suppressed: number;
  incidentId: string | null;
  rcaFailed: boolean;
  finished: boolean;
}

const STEPS: Step[] = [
  { key: 'commit', label: 'Bad commit pushed', detail: () => '"checkout: apply member discount before tax"' },
  { key: 'errors', label: 'Errors streaming in', detail: (r) => `${r.errors} of ${r.ticket.errorsToSend} error logs received over the live stream` },
  { key: 'alert', label: 'Alert fired once', detail: (r) => `threshold: ${r.ticket.threshold} errors in 60 s` },
  { key: 'suppressed', label: 'Duplicate alerts suppressed', detail: (r) => `${r.suppressed} folded into the one open incident` },
  { key: 'evidence', label: 'Evidence collected', detail: () => 'error groups, stack traces and affected files' },
  { key: 'commits', label: 'Suspect commit identified', detail: () => 'ranked by the stack trace, names in the error, and timing' },
  { key: 'similar', label: 'Similar past incidents found', detail: () => 'vector search over past error signatures' },
  { key: 'rca', label: 'Root-cause report written', detail: (r, aiOff) => (r.rcaFailed ? 'AI unavailable: evidence is complete' : aiOff ? 'saved from an earlier run, no AI call made' : 'evidence-cited, with a confidence level') },
];

/** Records a step once. Every step implies the commit, so a missed commit event can't leave it spinning. */
function withMark(marks: RunState['marks'], key: StepKey): RunState['marks'] {
  const now = Date.now();
  return { ...marks, commit: marks.commit ?? now, [key]: marks[key] ?? now };
}

const MAX_RUN_MS = 90_000;

/**
 * The simulator's "finished" can overtake the last logs, which are still in the
 * pipeline, so completion is judged by what has actually arrived.
 */
function isComplete(run: RunState): boolean {
  return Boolean(run.marks.rca) && run.finished && run.errors >= run.ticket.errorsToSend && run.suppressed >= run.ticket.expectedSuppressed;
}

/** Runs the demo simulation and narrates each pipeline stage as it really happens. */
export function SimulationPanel() {
  const { project, region } = useProject();
  const aiOff = region?.live === false;
  const [run, setRun] = useState<RunState | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const runRef = useRef<RunState | null>(null);
  runRef.current = run;
  /** Events that overtook the response to the request that started the run; null when not starting. */
  const early = useRef<LiveEvent[] | null>(null);

  // The time limit frees the button if the live stream dropped mid-run.
  const done = Boolean(run && (isComplete(run) || now - run.startedAt > MAX_RUN_MS));
  useEffect(() => {
    if (!run || done) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [run, done]);

  const mark = useCallback((key: StepKey, patch: Partial<RunState> = {}) => {
    setRun((r) => (r ? { ...r, ...patch, marks: withMark(r.marks, key) } : r));
  }, []);

  const apply = (event: LiveEvent): void => {
    const current = runRef.current;
    if (!current || isComplete(current)) return;
    switch (event.type) {
      case 'SIMULATION':
        if (event.simulationId !== current.ticket.simulationId) break;
        if (event.stage !== 'started') mark('commit');
        if (event.stage === 'finished') setRun((r) => (r ? { ...r, finished: true } : r));
        break;
      case 'LOGS': {
        const errors = event.logs.filter((l) => l.service === current.ticket.service && (l.level === 'error' || l.level === 'fatal')).length;
        if (errors > 0) setRun((r) => (r ? { ...r, errors: Math.min(r.ticket.errorsToSend, r.errors + errors), marks: withMark(r.marks, 'errors') } : r));
        break;
      }
      case 'INCIDENT_OPENED':
        if (event.service === current.ticket.service) mark('alert', { incidentId: event.incidentId });
        break;
      case 'ALERT_SUPPRESSED':
        if (event.service === current.ticket.service) mark('suppressed', { suppressed: Math.max(current.suppressed, event.suppressedCount) });
        break;
      case 'INCIDENT_UPDATED':
        if (current.incidentId && event.incidentId !== current.incidentId) break;
        if (event.stage === 'evidence') mark('evidence', { incidentId: event.incidentId });
        if (event.stage === 'commits') mark('commits');
        if (event.stage === 'similar') mark('similar');
        if (event.stage === 'rca_ready') mark('rca');
        if (event.stage === 'rca_failed') mark('rca', { rcaFailed: true });
        break;
      default:
        break;
    }
  };
  useLiveEvent((event) => {
    if (early.current) early.current.push(event);
    else apply(event);
  });

  const start = async (): Promise<void> => {
    setError(null);
    setStarting(true);
    early.current = [];
    try {
      const ticket = await api<SimulationTicket>('/demo/simulate', { method: 'POST' });
      const events = early.current;
      const first = events.findIndex((e) => e.type === 'SIMULATION' && e.simulationId === ticket.simulationId);
      const next: RunState = { ticket, startedAt: Date.now(), marks: {}, errors: 0, suppressed: 0, incidentId: null, rcaFailed: false, finished: false };
      setRun(next);
      runRef.current = next;
      events.slice(Math.max(first, 0)).forEach(apply);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not start the simulation.');
    } finally {
      early.current = null;
      setStarting(false);
    }
  };

  if (!project.isDemo) return null;
  const elapsed = (at: number | undefined) => (run && at ? `+${((at - run.startedAt) / 1000).toFixed(1)}s` : '');
  const activeIndex = run ? STEPS.findIndex((s) => !run.marks[s.key]) : -1;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-[15px] font-semibold tracking-tight">Simulate an incident</h2>
          <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-ink-3">
            Pushes a bad commit to the sample checkout service and streams real error logs through the pipeline: RabbitMQ, the ingestor, the alert gate{aiOff ? ' and the alert service' : ', the alert service and Gemini'}. Times below are measured in your browser.
          </p>
        </div>
        <Button variant="primary" onClick={start} loading={starting} disabled={Boolean(run && !done)} className="shrink-0">
          {!starting && <Play className="h-4 w-4" aria-hidden />}
          {run && !done ? 'Running' : run ? 'Run again' : 'Simulate an incident'}
        </Button>
      </div>
      {error && <Notice tone="warn" className="m-5">{error}</Notice>}
      {run && (
        <div className="px-5 py-4">
          <ol className="space-y-0" aria-live="polite">
            {STEPS.map((step, index) => {
              const at = run.marks[step.key];
              const isActive = !at && index === activeIndex && !done;
              const failed = step.key === 'rca' && run.rcaFailed;
              return (
                <li key={step.key} className="relative flex gap-3 pb-3 last:pb-0">
                  {index < STEPS.length - 1 && <span className={cn('absolute left-[9px] top-5 h-[calc(100%-12px)] w-px', at ? 'bg-signal/40' : 'bg-line')} aria-hidden />}
                  <span className="relative z-10 mt-0.5 flex h-[19px] w-[19px] items-center justify-center rounded-full border bg-surface" style={{ borderColor: at ? (failed ? 'rgb(var(--warn))' : 'rgb(var(--signal))') : 'rgb(var(--line-strong))' }}>
                    {at ? failed ? <X className="h-3 w-3 text-warn" aria-hidden /> : <Check className="h-3 w-3 text-signal" aria-hidden /> : isActive ? <Loader2 className="h-3 w-3 animate-spin text-ink-2" aria-hidden /> : <Circle className="h-1.5 w-1.5 fill-ink-3 text-ink-3" aria-hidden />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                    <div className="min-w-0">
                      <p className={cn('text-sm', at ? 'text-ink' : isActive ? 'text-ink-2' : 'text-ink-3')}>{step.label}</p>
                      {(at || isActive) && <p className="text-xs text-ink-3">{step.detail(run, aiOff)}</p>}
                    </div>
                    <span className="num font-mono text-xs text-ink-3">{at ? elapsed(at) : isActive ? `+${((now - run.startedAt) / 1000).toFixed(1)}s` : ''}</span>
                  </div>
                </li>
              );
            })}
          </ol>
          {run.incidentId && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-raised/50 px-4 py-3">
              <p className="text-sm text-ink-2">{done ? 'The incident is ready to read.' : 'The incident page fills in as each stage completes.'}</p>
              <Link href={`/app/${project.id}/incidents/${run.incidentId}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-signal hover:underline">
                Open the incident <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              {done && (
                <p className="w-full text-xs text-ink-3">
                  Use Claude Code? <Link href={`/app/${project.id}/settings#claude-code`} className="text-ink-2 underline underline-offset-2 hover:text-ink">Ask it about this incident</Link> with one command, no sign-up.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
