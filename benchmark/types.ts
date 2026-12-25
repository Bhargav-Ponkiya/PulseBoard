/** One commit in a scripted incident. */
export interface BenchmarkCommit {
  id: string;
  minutesBefore: number;
  message: string;
  files: Array<{ filename: string; patch: string | null }>;
}

/** One error group, as PulseBoard would collect it from the logs. */
export interface BenchmarkError {
  message: string;
  stack: string | null;
  count: number;
  /** When the group was first logged, in minutes before the incident opened. */
  firstSeenMinutesBefore: number;
}

/**
 * - clear: the evidence points at the commit that did it;
 * - misleading: another commit looks more suspicious, by time, place or words;
 * - no-culprit: no commit caused it.
 */
export type CaseKind = 'clear' | 'misleading' | 'no-culprit';

/** A scripted incident whose cause is known. */
export interface BenchmarkCase {
  id: string;
  kind: CaseKind;
  title: string;
  service: string;
  errors: BenchmarkError[];
  commits: BenchmarkCommit[];
  /** Id of the commit that caused it, or null when none did. */
  cause: string | null;
  /** What really happened, for a reader checking the label. */
  truth: string;
}

/** Shorthand for an error group. */
export function error(
  message: string,
  stack: string | null = null,
  options: { count?: number; firstSeen?: number } = {},
): BenchmarkError {
  return {
    message,
    stack,
    count: options.count ?? 12,
    firstSeenMinutesBefore: options.firstSeen ?? 1,
  };
}

/** Shorthand for a commit; `files` maps each path to its patch. */
export function commit(
  id: string,
  minutesBefore: number,
  message: string,
  files: Record<string, string | null>,
): BenchmarkCommit {
  return {
    id,
    minutesBefore,
    message,
    files: Object.entries(files).map(([filename, patch]) => ({
      filename,
      patch,
    })),
  };
}
