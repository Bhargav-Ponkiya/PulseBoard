import { extractFilePaths } from '@app/contracts';

export interface CandidateCommit {
  sha: string;
  message: string;
  author: string;
  committedAt: Date;
  files: Array<{ filename: string; patch: string | null }>;
}

export interface ErrorEvidence {
  message: string;
  stack: string | null;
}

export interface ScoredCommit<T extends CandidateCommit = CandidateCommit> {
  commit: T;
  score: number;
  minutesBeforeIncident: number;
  reasons: string[];
}

/** How far back commits are considered. */
export const CORRELATION_LOOKBACK_HOURS = 48;
/** Commits scoring below this are not shown as suspects. */
export const MIN_SUSPECT_SCORE = 0.25;

const WEIGHTS = { recency: 0.4, files: 0.45, keywords: 0.15 } as const;
const RECENCY_HALF_LIFE_MINUTES = 90;
const STOPWORDS = new Set([
  'error',
  'errors',
  'failed',
  'failure',
  'cannot',
  'could',
  'undefined',
  'null',
  'reading',
  'properties',
  'property',
  'object',
  'function',
  'type',
  'typeerror',
  'referenceerror',
  'request',
  'response',
  'status',
  'with',
  'from',
  'that',
  'this',
  'when',
  'what',
  'have',
  'been',
  'into',
  'than',
  'then',
  'there',
  'their',
  'true',
  'false',
  'return',
  'const',
  'async',
  'await',
  'value',
  'values',
  'unknown',
  'exception',
  'internal',
  'server',
  'service',
  'timeout',
  'stack',
  'node',
  'modules',
  'dist',
  'src',
  'lib',
  'index',
]);

/** Identifiers worth matching against commit text (lower-case, ≥ 4 chars, not generic words). */
export function keywordsOf(text: string): Set<string> {
  const words = text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  return new Set(words);
}

function basename(path: string): string {
  return path.split('/').pop() ?? path;
}

function dirname(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}

function pathsMatch(a: string, b: string): boolean {
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
}

/**
 * Ranks commits by how likely each caused the incident, using three signals:
 * - recency: exponential decay, half-life 90 minutes before the incident;
 * - file overlap: a changed file appears in an error stack (strongest signal);
 *   a changed file in the same directory or with the same name scores half;
 * - keyword overlap: identifiers from the error text found in the commit
 *   message or diff.
 * Returns commits with a score ≥ MIN_SUSPECT_SCORE, best first, with the
 * human-readable reasons shown in the UI and given to the model.
 */
export function scoreCommits<T extends CandidateCommit>(
  incidentStartedAt: Date,
  commits: T[],
  evidence: ErrorEvidence[],
  limit = 3,
): Array<ScoredCommit<T>> {
  const errorText = evidence
    .map((e) => `${e.message}\n${e.stack ?? ''}`)
    .join('\n');
  const errorPaths = extractFilePaths(errorText);
  const errorKeywords = keywordsOf(evidence.map((e) => e.message).join(' '));

  const scored = commits
    .filter((c) => c.committedAt.getTime() <= incidentStartedAt.getTime())
    .map((commit) => {
      const reasons: string[] = [];
      const minutesBefore = Math.max(
        0,
        Math.round(
          (incidentStartedAt.getTime() - commit.committedAt.getTime()) / 60000,
        ),
      );
      if (minutesBefore > CORRELATION_LOOKBACK_HOURS * 60) return null;

      const recency = Math.pow(0.5, minutesBefore / RECENCY_HALF_LIFE_MINUTES);
      if (minutesBefore <= 60)
        reasons.push(`committed ${minutesBefore} min before the incident`);

      let fileScore = 0;
      const changed = commit.files.map((f) => f.filename);
      const exact = changed.filter((f) =>
        errorPaths.some((p) => pathsMatch(f, p)),
      );
      if (exact.length > 0) {
        fileScore = 1;
        reasons.push(
          `changed ${exact.slice(0, 2).join(', ')}, which appears in the error stack`,
        );
      } else {
        const near = changed.filter((f) =>
          errorPaths.some(
            (p) =>
              basename(p) === basename(f) ||
              (dirname(p) !== '' && dirname(p) === dirname(f)),
          ),
        );
        if (near.length > 0) {
          fileScore = 0.5;
          reasons.push(`changed ${near[0]}, next to code in the error stack`);
        }
      }

      const commitText = `${commit.message}\n${commit.files.map((f) => `${f.filename}\n${f.patch ?? ''}`).join('\n')}`;
      const commitKeywords = keywordsOf(commitText);
      const shared = [...errorKeywords].filter((k) => commitKeywords.has(k));
      const keywordScore = Math.min(1, shared.length / 3);
      if (shared.length > 0)
        reasons.push(
          `mentions ${shared
            .slice(0, 3)
            .map((k) => `"${k}"`)
            .join(', ')} from the error`,
        );

      const score =
        WEIGHTS.recency * recency +
        WEIGHTS.files * fileScore +
        WEIGHTS.keywords * keywordScore;
      return {
        commit,
        score: Math.round(score * 100) / 100,
        minutesBeforeIncident: minutesBefore,
        reasons,
      };
    })
    .filter(
      (s): s is ScoredCommit<T> => s !== null && s.score >= MIN_SUSPECT_SCORE,
    );

  scored.sort(
    (a, b) =>
      b.score - a.score || a.minutesBeforeIncident - b.minutesBeforeIncident,
  );
  return scored.slice(0, limit);
}
