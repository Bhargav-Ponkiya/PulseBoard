import { extractStackFrames, StackFrame } from '@app/contracts';
import { cannotAffectProduction, FileDiff, parseDiff } from './commit-diff';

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
  /** When this error began to repeat; a later commit is not named as its cause. */
  began?: Date;
}

export interface ScoredCommit<T extends CandidateCommit = CandidateCommit> {
  commit: T;
  score: number;
  /** True for the one commit named as the likely cause. Absent evidence, no commit is. */
  likely: boolean;
  minutesBeforeIncident: number;
  reasons: string[];
}

/** How far back commits are considered. */
export const CORRELATION_LOOKBACK_HOURS = 48;
/**
 * Diffs fetched per incident, for the commits that rank highest without one.
 * GitHub allows 60 requests an hour without a token.
 */
export const MAX_DIFF_REQUESTS = 8;
/** Evidence (0-1, timing not included) a commit needs to be named as the likely cause. */
export const LIKELY_EVIDENCE = 0.45;

/** How much each kind of evidence can prove on its own. */
const WEIGHTS = { place: 0.8, words: 0.7 } as const;
/** Share of the score that comes from timing. It orders commits, but never makes one the likely cause. */
const RECENCY_SHARE = 0.15;
const RECENCY_HALF_LIFE_MINUTES = 90;
const CLOCK_SKEW_MS = 60_000;
/** Lines around a change that still count as the changed place. */
const LINE_MARGIN = 3;
/** Upper bounds, so that one huge log message can't hold up the process. */
const MAX_FRAMES = 40;
const MAX_NAMES = 40;
/** Share of its evidence that a commit keeps when the error was already repeating before it. */
const AFTER_START_FACTOR = 0.5;
/** Names found in this many commits say nothing about one of them. */
const COMMON_IN_COMMITS = 3;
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

/** Names in an error message that are precise enough to search a diff for: quoted, snake_case or camelCase. */
export function identifiersOf(message: string): Set<string> {
  const found = [
    ...[...message.matchAll(/["'`]([\w$./:@-]{4,80})["'`]/g)].map((m) => m[1]),
    ...(message.match(/\b[a-zA-Z]+_\w+\b|\b[a-z]+[A-Z]\w+\b/g) ?? []),
  ];
  return new Set(found.filter((f) => !STOPWORDS.has(f.toLowerCase())));
}

const SCRIPT = /\.(tsx?|jsx?|mjs)$/;
const BUILD_FOLDER = /^(dist|build|out)$/;

/** Makes `/app/dist/cart/totals.js` and `src/cart/totals.ts` comparable. */
function comparable(path: string): string {
  return path
    .replace(SCRIPT, '')
    .split('/')
    .filter((p) => p && p !== 'src' && !BUILD_FOLDER.test(p))
    .join('/');
}

/** Compiled files have other line numbers than their source. */
function isCompiled(framePath: string, filename: string): boolean {
  return (
    SCRIPT.test(framePath) &&
    (framePath.split('/').some((p) => BUILD_FOLDER.test(p)) ||
      (/\.m?js$/.test(framePath) && /\.tsx?$/.test(filename)))
  );
}

/** True when a path from a stack trace, which may be longer or shorter, is this file. */
function sameFile(frame: string, file: string): boolean {
  return (
    frame === file ||
    file.endsWith(`/${frame}`) ||
    // A lone name such as "index" would match every folder's index.
    (file.includes('/') && frame.endsWith(`/${file}`))
  );
}

function dirname(path: string): string {
  return path.split('/').slice(0, -1).join('/');
}

function sameFolder(frame: string, file: string): boolean {
  const [a, b] = [dirname(frame), dirname(file)];
  return b !== '' && (a === b || a.endsWith(`/${b}`));
}

interface Finding {
  strength: number;
  reason: string | null;
}
const NOTHING: Finding = { strength: 0, reason: null };

interface Place extends StackFrame {
  comparable: string;
}

interface PlacedDiff extends FileDiff {
  comparable: string;
}

/** Compares the changed files with the places in the stack trace. */
function comparePlaces(diffs: PlacedDiff[], places: Place[]): Finding {
  let best = NOTHING;
  const consider = (strength: number, reason: () => string) => {
    if (strength > best.strength) best = { strength, reason: reason() };
  };
  places.forEach((place, index) => {
    // The innermost frame is where it broke; its callers matter a little less.
    const depth = index === 0 ? 1 : 0.85;
    for (const diff of diffs) {
      const name = diff.filename;
      if (sameFile(place.comparable, diff.comparable)) {
        const line = isCompiled(place.path, name) ? null : place.line;
        if (
          line !== null &&
          diff.ranges.some(
            (r) => line >= r.from - LINE_MARGIN && line <= r.to + LINE_MARGIN,
          )
        )
          consider(
            depth,
            () =>
              `changed ${name} at line ${line}, which is in the error stack`,
          );
        else if (line === null || !diff.complete)
          consider(
            0.75 * depth,
            () => `changed ${name}, which appears in the error stack`,
          );
        else
          consider(
            0.35 * depth,
            () => `changed ${name}, but not near the failing line`,
          );
      } else if (
        best.strength < 0.2 &&
        sameFolder(place.comparable, diff.comparable)
      )
        consider(0.2, () => `changed ${name}, next to code in the error stack`);
    }
  });
  return best;
}

/** Everything a commit says, split by how much a match in it proves. */
function textOf(commit: CandidateCommit, diffs: FileDiff[]) {
  return {
    changed: diffs.flatMap((d) => d.changed).join('\n'),
    around: [
      commit.message,
      ...diffs.flatMap((d) => [d.filename, ...d.context]),
    ].join('\n'),
  };
}

function hasName(text: string, name: string): boolean {
  let at = text.indexOf(name);
  while (at >= 0) {
    const before = text[at - 1] ?? ' ';
    const after = text[at + name.length] ?? ' ';
    if (!/[\w$]/.test(before) && !/[\w$]/.test(after)) return true;
    at = text.indexOf(name, at + 1);
  }
  return false;
}

/** Compares the words of a commit with the words of the error. */
function compareWords(
  text: ReturnType<typeof textOf>,
  words: Set<string>,
  names: string[],
  keywords: string[],
): Finding {
  const quote = (terms: string[]) =>
    terms
      .slice(0, 3)
      .map((w) => `"${w}"`)
      .join(', ');
  const changed = names.filter((n) => hasName(text.changed, n));
  if (changed.length > 0)
    return {
      strength: 1,
      reason: `changed code with ${quote(changed)}, named in the error`,
    };
  const around = names.filter((n) => hasName(text.around, n));
  if (around.length > 0)
    return {
      strength: 0.65,
      reason: `changed code around ${quote(around)}, named in the error`,
    };
  const shared = keywords.filter((k) => words.has(k));
  if (shared.length === 0) return NOTHING;
  return {
    strength: 0.5 * Math.min(1, shared.length / 4),
    reason: `mentions ${quote(shared)} from the error`,
  };
}

/**
 * Ranks commits by how likely each caused the incident, and names the likely
 * cause only when there is evidence for one. Evidence is:
 * - place: the commit changed a line, file or folder in the stack trace;
 * - words: names or words of the error appear in the commit.
 * Timing breaks ties but proves nothing, because something is nearly always
 * committed shortly before an incident. Commits that cannot be the cause (docs,
 * tests, comments, formatting) are left out. A commit made while the error was
 * already repeating is listed, but never named.
 *
 * Accuracy is measured by `npm run benchmark`; run it after any change here.
 */
export function scoreCommits<T extends CandidateCommit>(
  incidentStartedAt: Date,
  commits: T[],
  evidence: ErrorEvidence[],
  limit = 3,
): Array<ScoredCommit<T>> {
  const incidentAt = incidentStartedAt.getTime();
  const errors = evidence.map((e) => ({
    began: e.began?.getTime() ?? incidentAt,
    places: extractStackFrames(`${e.message}\n${e.stack ?? ''}`)
      .slice(0, MAX_FRAMES)
      .map((f) => ({ ...f, comparable: comparable(f.path) })),
    names: [...identifiersOf(e.message)].slice(0, MAX_NAMES),
    keywords: [...keywordsOf(e.message)],
  }));
  const isInStack = (filename: string) =>
    errors.some((e) =>
      e.places.some((p) => sameFile(p.comparable, comparable(filename))),
    );

  const candidates = commits
    .filter((c) => {
      const age = incidentAt - c.committedAt.getTime();
      return age >= 0 && age <= CORRELATION_LOOKBACK_HOURS * 3600_000;
    })
    .filter((c) => !cannotAffectProduction(c.files, isInStack))
    .map((commit) => {
      const diffs = commit.files.map((f) => ({
        ...parseDiff(f),
        comparable: comparable(f.filename),
      }));
      const text = textOf(commit, diffs);
      const words = keywordsOf(`${text.around}\n${text.changed}`);
      return { commit, diffs, text, words };
    });
  const uses = new Map<string, number>();
  for (const name of new Set(errors.flatMap((e) => e.names)))
    uses.set(
      name,
      candidates.filter(
        ({ text }) => hasName(text.changed, name) || hasName(text.around, name),
      ).length,
    );

  const scored = candidates.map(({ commit, diffs, text, words }) => {
    const committedAt = commit.committedAt.getTime();
    let found = { proof: 0, tooLate: false, reasons: [] as string[] };
    for (const e of errors) {
      const place = comparePlaces(diffs, e.places);
      const wording = compareWords(
        text,
        words,
        e.names.filter((n) => (uses.get(n) ?? 0) < COMMON_IN_COMMITS),
        e.keywords,
      );
      const tooLate = committedAt > e.began + CLOCK_SKEW_MS;
      const proof =
        (1 -
          (1 - WEIGHTS.place * place.strength) *
            (1 - WEIGHTS.words * wording.strength)) *
        (tooLate ? AFTER_START_FACTOR : 1);
      if (proof > found.proof)
        found = {
          proof,
          tooLate,
          reasons: [
            place.reason,
            wording.reason,
            tooLate ? 'committed when this error was already repeating' : null,
          ].filter((r) => r !== null),
        };
    }

    const minutes = Math.round((incidentAt - committedAt) / 60000);
    const recency = Math.pow(0.5, minutes / RECENCY_HALF_LIFE_MINUTES);
    const score = (1 - RECENCY_SHARE) * found.proof + RECENCY_SHARE * recency;
    return {
      commit,
      score: Math.round(score * 100) / 100,
      enough: found.proof >= LIKELY_EVIDENCE && !found.tooLate,
      minutesBeforeIncident: minutes,
      reasons: [
        ...(minutes <= 60
          ? [`committed ${minutes} min before the incident`]
          : []),
        ...found.reasons,
      ],
    };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score || a.minutesBeforeIncident - b.minutesBeforeIncident,
  );
  return scored.slice(0, limit).map(({ enough, ...rest }, index) => ({
    ...rest,
    likely: index === 0 && enough,
  }));
}
