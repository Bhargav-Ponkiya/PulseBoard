import { createHash } from 'crypto';
import {
  buildRcaPrompt,
  RCA_SYSTEM_PROMPT,
  RcaInput,
  RcaReportOutput,
} from '@app/ai';
import { extractStackFrames } from '@app/contracts';
import { toSuspectCommit } from '../apps/alert-service/src/correlation/suspect-commit';
import { toRcaInput } from '../apps/alert-service/src/rca/rca.service';
import { CaseResult, INCIDENT_AT } from './evaluate';

/** What the model wrote for one case, before PulseBoard removes invented references. */
export interface SavedAnswer {
  /** Changes when the model would be asked something else. */
  asked: string;
  report: RcaReportOutput;
}

export interface SavedAnswers {
  model: string;
  writtenOn: string;
  answers: Record<string, SavedAnswer>;
}

/** The model input PulseBoard would build for a ranked case. */
export function reportInput({ case: item, ranked }: CaseResult): RcaInput {
  const first = item.errors[0].message.split('\n')[0];
  return toRcaInput({
    title: `${item.service}: ${first}`.slice(0, 200),
    service: item.service,
    source: 'error_rate',
    startedAt: INCIDENT_AT,
    errorCount: item.errors.reduce((sum, e) => sum + e.count, 0),
    suppressedCount: 0,
    evidence: item.errors.map((e, i) => {
      const seen = new Date(
        INCIDENT_AT.getTime() - e.firstSeenMinutesBefore * 60000,
      ).toISOString();
      return {
        ref: `E${i + 1}`,
        fingerprint: '',
        service: item.service,
        level: 'error',
        message: e.message,
        count: e.count,
        firstSeen: seen,
        lastSeen: seen,
        sampleLogId: '',
        stack: e.stack,
        filePaths: [],
      };
    }),
    suspectCommits: ranked.map((r, i) =>
      toSuspectCommit(
        {
          ...r,
          commit: {
            ...r.commit,
            authorAvatarUrl: null,
            url: null,
            files: r.commit.files.map((f) => ({
              ...f,
              status: 'modified',
              additions: 0,
              deletions: 0,
            })),
          },
        },
        i,
      ),
    ),
    similarIncidents: [],
  });
}

/** Identifies what the model is asked, so that saved answers can't outlive a change to it. */
export function questionId(input: RcaInput): string {
  return createHash('sha256')
    .update(`${RCA_SYSTEM_PROMPT}\n${buildRcaPrompt(input)}`)
    .digest('hex')
    .slice(0, 12);
}

export interface Citations {
  /** References such as E1 or C2, in the list and in the text. */
  refs: number;
  realRefs: number;
  /** File names and commit hashes in the text. */
  names: number;
  realNames: number;
  invented: string[];
}

/** Counts what a report cites and how much of it exists in what the model was given. */
export function checkCitations(
  report: RcaReportOutput,
  input: RcaInput,
): Citations {
  const text = [
    report.summary,
    report.probableCause,
    report.confidenceReason,
    report.immediateFix,
    ...report.followUps,
    ...report.citedEvidence.map((c) => c.why),
  ].join('\n');
  const refs = [
    ...report.citedEvidence.map((c) => c.ref.trim().toUpperCase()),
    ...(text.match(/\b[ECS]\d{1,2}\b/g) ?? []),
  ];
  const known = new Set(
    [...input.evidence, ...input.commits, ...input.similar].map((x) => x.ref),
  );
  const names = [
    ...extractStackFrames(text)
      .map((f) => f.path)
      .filter((path) => path !== 'Node.js'),
    ...(text.match(/\b(?=[a-f]*\d)[0-9a-f]{7,40}\b/g) ?? []),
    ...(report.suspectCommitSha ? [report.suspectCommitSha] : []),
  ];
  const given = buildRcaPrompt(input);
  const inventedRefs = refs.filter((r) => !known.has(r));
  const inventedNames = names.filter((n) => !given.includes(n));
  return {
    refs: refs.length,
    realRefs: refs.length - inventedRefs.length,
    names: names.length,
    realNames: names.length - inventedNames.length,
    invented: [...inventedRefs, ...inventedNames],
  };
}

/** The case id of the commit a report names, or null. */
export function blamedByReport(
  report: RcaReportOutput,
  { ranked }: CaseResult,
): string | null {
  const sha = report.suspectCommitSha;
  if (!sha) return null;
  return ranked.find((r) => r.commit.sha.startsWith(sha))?.commit.id ?? null;
}
