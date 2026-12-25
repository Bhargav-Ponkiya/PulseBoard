import { createHash } from 'crypto';
import {
  CandidateCommit,
  MAX_DIFF_REQUESTS,
  ScoredCommit,
  scoreCommits,
} from '../apps/alert-service/src/correlation/commit-correlation';
import { BACKGROUND_COMMITS } from './cases/background';
import { BenchmarkCase, BenchmarkCommit } from './types';

export const INCIDENT_AT = new Date('2026-01-15T12:00:00Z');

type BenchmarkCandidate = CandidateCommit & { id: string };

/** What the ranking said about one case. */
export interface CaseResult {
  case: BenchmarkCase;
  ranked: Array<ScoredCommit<BenchmarkCandidate>>;
  /** Listed commit ids, best first. */
  listed: string[];
  /** The commit named as the likely cause, or null. */
  blamed: string | null;
}

/** Totals over a set of cases. Counts, so that a small sample stays visible. */
export interface Totals {
  cases: number;
  withCause: number;
  withoutCause: number;
  rightFirst: number;
  rightInTop3: number;
  /** Cases with a cause where the right commit was named as the likely cause. */
  rightBlamed: number;
  /** Cases with a cause where another commit was named. */
  wrongBlamed: number;
  /** Cases without a cause where a commit was named anyway. */
  falseBlame: number;
}

/** A stable, made-up SHA for a scripted commit. */
export function shaOf(caseId: string, commitId: string): string {
  return createHash('sha1').update(`${caseId}/${commitId}`).digest('hex');
}

/** Converts a scripted commit to what the ranking receives. */
export function toCandidate(
  item: BenchmarkCase,
  commit: BenchmarkCommit,
): BenchmarkCandidate {
  return {
    id: commit.id,
    sha: shaOf(item.id, commit.id),
    message: commit.message,
    author: 'dev',
    committedAt: new Date(INCIDENT_AT.getTime() - commit.minutesBefore * 60000),
    files: commit.files,
  };
}

/** The commits of a case and the ordinary work around them. */
export function commitsOf(item: BenchmarkCase): BenchmarkCommit[] {
  if (item.commits.length === 0) return [];
  return [...item.commits, ...BACKGROUND_COMMITS];
}

/**
 * Runs the production ranking on one case, as the service does for a repository
 * connected by webhook: rank on messages and file names, read the diffs of the
 * best few, rank again. `diffs: false` stops after the first step, which is what
 * happens when GitHub can't be read.
 */
export function rankCase(item: BenchmarkCase, diffs = true): CaseResult {
  const full = commitsOf(item).map((c) => toCandidate(item, c));
  const errors = item.errors.map((e) => ({
    message: e.message,
    stack: e.stack,
    firstSeen: new Date(
      INCIDENT_AT.getTime() - e.firstSeenMinutesBefore * 60000,
    ),
  }));
  let known = full.map((c) => ({
    ...c,
    files: c.files.map((f) => ({ ...f, patch: null as string | null })),
  }));
  if (diffs) {
    const read = scoreCommits(
      INCIDENT_AT,
      known,
      errors,
      MAX_DIFF_REQUESTS,
    ).map((r) => r.commit.id);
    known = known.map((c, i) => (read.includes(c.id) ? full[i] : c));
  }
  const ranked = scoreCommits(INCIDENT_AT, known, errors);
  return {
    case: item,
    ranked,
    listed: ranked.map((r) => r.commit.id),
    blamed: ranked.find((r) => r.likely)?.commit.id ?? null,
  };
}

/** True when the ranking was right: the real cause named, or nobody blamed when nobody was at fault. */
export function isRight(result: CaseResult): boolean {
  return result.blamed === result.case.cause;
}

/** Adds up results. */
export function totalsOf(results: CaseResult[]): Totals {
  const withCause = results.filter((r) => r.case.cause !== null);
  const without = results.filter((r) => r.case.cause === null);
  return {
    cases: results.length,
    withCause: withCause.length,
    withoutCause: without.length,
    rightFirst: withCause.filter((r) => r.listed[0] === r.case.cause).length,
    rightInTop3: withCause.filter((r) =>
      r.listed.slice(0, 3).includes(r.case.cause ?? ''),
    ).length,
    rightBlamed: withCause.filter((r) => r.blamed === r.case.cause).length,
    wrongBlamed: withCause.filter(
      (r) => r.blamed !== null && r.blamed !== r.case.cause,
    ).length,
    falseBlame: without.filter((r) => r.blamed !== null).length,
  };
}
