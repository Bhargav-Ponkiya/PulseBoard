import { Commit, SuspectCommit } from '@app/database';
import { ScoredCommit } from './commit-correlation';

const DIFF_EXCERPT_LINES = 30;

type RankedCommit = Pick<
  Commit,
  | 'sha'
  | 'message'
  | 'author'
  | 'authorAvatarUrl'
  | 'url'
  | 'committedAt'
  | 'files'
>;

/** Converts a ranked commit to what is stored on the incident, shown on its page and given to the model. */
export function toSuspectCommit(
  item: ScoredCommit<RankedCommit>,
  index: number,
): SuspectCommit {
  const { commit } = item;
  return {
    ref: `C${index + 1}`,
    sha: commit.sha,
    message: commit.message,
    author: commit.author,
    authorAvatarUrl: commit.authorAvatarUrl,
    url: commit.url,
    committedAt: commit.committedAt.toISOString(),
    minutesBeforeIncident: item.minutesBeforeIncident,
    score: item.score,
    likely: item.likely,
    reasons: item.reasons,
    files: commit.files.map((f) => ({
      filename: f.filename,
      additions: f.additions,
      deletions: f.deletions,
      status: f.status,
    })),
    diffExcerpt: diffExcerpt(commit.files),
  };
}

/** First lines of the patches, prioritising files that changed the most. */
function diffExcerpt(files: Commit['files']): string | null {
  const withPatch = files.filter((f) => f.patch);
  if (withPatch.length === 0) return null;
  withPatch.sort(
    (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
  );
  const lines: string[] = [];
  for (const file of withPatch) {
    lines.push(`--- ${file.filename}`);
    lines.push(...(file.patch ?? '').split('\n'));
    if (lines.length >= DIFF_EXCERPT_LINES) break;
  }
  return lines.slice(0, DIFF_EXCERPT_LINES).join('\n');
}
