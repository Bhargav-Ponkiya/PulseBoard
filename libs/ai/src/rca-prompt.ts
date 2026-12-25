import { z } from 'zod';

/** Everything the model is allowed to reason about. Each item has a citable ref. */
export interface RcaInput {
  incident: {
    title: string;
    service: string;
    source: 'error_rate' | 'monitor';
    startedAt: string;
    errorCount: number;
    signalSummary: string;
  };
  evidence: Array<{
    ref: string;
    level: string;
    message: string;
    count: number;
    firstSeen: string;
    stack: string | null;
  }>;
  commits: Array<{
    ref: string;
    sha: string;
    message: string;
    author: string;
    minutesBeforeIncident: number;
    score: number;
    /** True for the one commit the ranking names as the likely cause. */
    likely: boolean;
    reasons: string[];
    files: string[];
    diffExcerpt: string | null;
  }>;
  similar: Array<{
    ref: string;
    title: string;
    similarity: number;
    message: string;
    resolution: string | null;
  }>;
}

export const rcaReportSchema = z.object({
  summary: z
    .string()
    .min(1)
    .max(400)
    .describe(
      'One or two sentences an on-call engineer can read in 10 seconds.',
    ),
  probableCause: z
    .string()
    .min(1)
    .max(1200)
    .describe('The most likely root cause, grounded in the cited evidence.'),
  confidence: z.enum(['high', 'medium', 'low']),
  confidenceReason: z
    .string()
    .min(1)
    .max(400)
    .describe(
      'Why this confidence level: what supports it and what is missing.',
    ),
  citedEvidence: z
    .array(z.object({ ref: z.string().max(8), why: z.string().max(300) }))
    .max(8)
    .describe('Refs (E1, C1, S1…) from the input that support the cause.'),
  suspectCommitSha: z
    .string()
    .max(40)
    .nullable()
    .describe('Full SHA of the commit most likely responsible, or null.'),
  immediateFix: z
    .string()
    .min(1)
    .max(600)
    .describe('The safest action to restore service now (e.g. revert C1).'),
  followUps: z.array(z.string().max(200)).max(4),
  severity: z.enum(['critical', 'major', 'minor']),
});

export type RcaReportOutput = z.infer<typeof rcaReportSchema>;

export const RCA_SYSTEM_PROMPT = [
  'You are an experienced site reliability engineer writing a root-cause analysis during a live incident.',
  'Use ONLY the evidence provided. Every claim must be supported by a cited ref (E# = error group, C# = commit, S# = similar past incident).',
  'If the evidence does not identify a cause, say so plainly and use confidence "low". Never invent files, commits, people or numbers.',
  'Something is nearly always committed shortly before an incident, so timing alone never makes a commit the cause. Name a suspect commit only if its diff or files explain the error; otherwise return null, which is a normal, useful answer (outages, full disks, expired keys, bad input).',
  'Confidence: "high" only when an error stack or message points at code changed by a cited commit made shortly before the incident;',
  '"medium" when timing or wording suggests a link without direct proof; otherwise "low".',
  'Severity: "critical" for a user-facing outage or data loss, "major" for a degraded core path, "minor" otherwise.',
  'Be concise and concrete. Prefer "revert C1" over generic advice when a commit is the likely cause.',
].join('\n');

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** Builds the user prompt. Pure and deterministic, so it can be unit-tested and logged. */
export function buildRcaPrompt(input: RcaInput): string {
  const lines: string[] = [];
  lines.push(`INCIDENT: ${input.incident.title}`);
  lines.push(`Service: ${input.incident.service}`);
  lines.push(
    `Opened by: ${input.incident.source === 'monitor' ? 'uptime monitor failure' : 'error-rate threshold'}`,
  );
  lines.push(`Started at: ${input.incident.startedAt}`);
  lines.push(`Signal: ${input.incident.signalSummary}`);
  lines.push('');

  lines.push('ERROR GROUPS (most frequent first):');
  if (input.evidence.length === 0) lines.push('- none collected');
  for (const e of input.evidence) {
    lines.push(
      `[${e.ref}] ${e.level.toUpperCase()} ×${e.count} since ${e.firstSeen}: ${clip(e.message, 400)}`,
    );
    if (e.stack)
      lines.push(`     stack: ${clip(e.stack.replace(/\s+/g, ' '), 500)}`);
  }
  lines.push('');

  lines.push('RECENT COMMITS (ranked by correlation score 0-1):');
  if (input.commits.length === 0)
    lines.push('- no commit in the correlation window could have caused this');
  else {
    const likely = input.commits.find((c) => c.likely);
    lines.push(
      likely
        ? `Checked in code: ${likely.ref} has evidence linking it to the error.`
        : 'Checked in code: no commit has enough evidence linking it to the error. These are only the closest.',
    );
  }
  for (const c of input.commits) {
    lines.push(
      `[${c.ref}] ${c.sha.slice(0, 7)} (full: ${c.sha}) by ${c.author}, ${c.minutesBeforeIncident} min before incident, score ${c.score.toFixed(2)}: ${clip(c.message, 200)}`,
    );
    if (c.reasons.length)
      lines.push(`     why ranked: ${c.reasons.join('; ')}`);
    if (c.files.length)
      lines.push(`     files: ${c.files.slice(0, 10).join(', ')}`);
    if (c.diffExcerpt) lines.push(`     diff:\n${clip(c.diffExcerpt, 1200)}`);
  }
  lines.push('');

  lines.push('SIMILAR PAST INCIDENTS (vector similarity 0-1):');
  if (input.similar.length === 0) lines.push('- none found');
  for (const s of input.similar) {
    lines.push(
      `[${s.ref}] similarity ${s.similarity.toFixed(2)} — ${clip(s.title, 150)}: ${clip(s.message, 200)}`,
    );
    if (s.resolution)
      lines.push(`     past resolution: ${clip(s.resolution, 300)}`);
  }
  lines.push('');
  lines.push('Return the JSON report.');
  return lines.join('\n');
}

/**
 * Removes citations of refs that do not exist and a suspect SHA that is not one
 * of the candidate commits, so the UI never links to something invented.
 */
export function sanitizeRca(
  report: RcaReportOutput,
  input: RcaInput,
): RcaReportOutput {
  const validRefs = new Set([
    ...input.evidence.map((e) => e.ref),
    ...input.commits.map((c) => c.ref),
    ...input.similar.map((s) => s.ref),
  ]);
  const shaMatch = report.suspectCommitSha
    ? input.commits.find(
        (c) =>
          c.sha === report.suspectCommitSha ||
          c.sha.startsWith(report.suspectCommitSha ?? '~'),
      )
    : undefined;
  const citedEvidence = report.citedEvidence.filter((c) =>
    validRefs.has(c.ref.trim().toUpperCase()),
  );
  return {
    ...report,
    citedEvidence: citedEvidence.map((c) => ({
      ...c,
      ref: c.ref.trim().toUpperCase(),
    })),
    suspectCommitSha: shaMatch ? shaMatch.sha : null,
    // A report that cites nothing cannot claim high confidence.
    confidence:
      citedEvidence.length === 0 && report.confidence === 'high'
        ? 'medium'
        : report.confidence,
  };
}

/**
 * Deterministic report used when AI_PROVIDER=mock (CI and end-to-end tests).
 * It is labelled as such in the UI via the model name "mock".
 */
export function buildMockRca(input: RcaInput): RcaReportOutput {
  const topError = input.evidence[0];
  const topCommit = input.commits[0];
  const linked = Boolean(topError && topCommit?.likely);
  return {
    summary: topError
      ? `${input.incident.service} is failing with "${clip(topError.message, 80)}".`
      : `${input.incident.service} stopped responding.`,
    probableCause: linked
      ? `Errors started ${topCommit.minutesBeforeIncident} min after commit ${topCommit.sha.slice(0, 7)} ("${clip(topCommit.message, 80)}"), which touched files in the error stack.`
      : 'The evidence does not point at a specific change.',
    confidence: linked ? 'medium' : 'low',
    confidenceReason: linked
      ? 'Timing and file overlap match; no direct proof.'
      : 'No commit correlates with the errors.',
    citedEvidence: [
      ...(topError
        ? [{ ref: topError.ref, why: 'Most frequent error group' }]
        : []),
      ...(linked
        ? [
            {
              ref: topCommit.ref,
              why: 'Changed files in the stack shortly before',
            },
          ]
        : []),
    ],
    suspectCommitSha: linked ? topCommit.sha : null,
    immediateFix: linked
      ? `Revert ${topCommit.sha.slice(0, 7)} and redeploy.`
      : 'Check the latest deploy and roll back if needed.',
    followUps: ['Add a regression test for this path.'],
    severity: 'major',
  };
}
