/** Patches are stored up to this many lines, so a longer one is only partly known. */
export const MAX_PATCH_LINES = 40;
/** Patches sent to /ingest/commits are cut to this many characters. */
export const MAX_PATCH_CHARS = 4000;
/** File lists are cut too. From this length on, some files may be missing. */
export const MAX_LISTED_FILES = 50;

export interface ChangedFile {
  filename: string;
  patch: string | null;
}

/** What is known about one changed file. */
export interface FileDiff {
  filename: string;
  /** False when there is no patch or it was cut off: nothing may be concluded from what is missing. */
  complete: boolean;
  /** Line ranges of the new file that the patch covers. */
  ranges: Array<{ from: number; to: number }>;
  /** Added and removed lines, without their markers. */
  changed: string[];
  /** Unchanged lines and the function names Git prints beside each range. */
  context: string[];
}

const NOT_RUN_IN_PRODUCTION = [
  /\.(md|rst)$/i,
  /^(tests?|e2e|spec|\.github)\//,
  /(^|\/)__tests__\//,
  /(^|\/)src\/test\/(java|kotlin|resources)\//,
  /\.(spec|test|e2e-spec|int-spec)\.\w+$/,
  /_test\.go$/,
  /(^|\/)test_\w+\.py$/,
  /(^|\/)LICENSE$/,
];
const HASH_COMMENTS = /\.(py|rb|ya?ml|sh|toml)$/;
const DASH_COMMENTS = /\.(sql|lua)$/;
const SLASH_COMMENTS = /\.([mc]?[jt]sx?|java|go|cs|php|css|scss)$/;
/** Files where indentation is part of the meaning. */
const INDENTATION_MATTERS = /\.(py|ya?ml)$/;

function isComment(line: string, filename: string): boolean {
  if (HASH_COMMENTS.test(filename)) return /^#(?!!)/.test(line);
  if (DASH_COMMENTS.test(filename)) return /^--\s/.test(line);
  // `*p = v` is Go, `* text` is the inside of a comment.
  if (SLASH_COMMENTS.test(filename))
    return /^(\/\/(?!go:)|\*(\s|\/$|$)|\/\*(?!.*\*\/.))/.test(line);
  return false;
}

/** Reads a unified diff. */
export function parseDiff(file: ChangedFile): FileDiff {
  const lines = file.patch?.split('\n') ?? [];
  const diff: FileDiff = {
    filename: file.filename,
    complete:
      Boolean(file.patch) &&
      lines.length < MAX_PATCH_LINES &&
      (file.patch ?? '').length < MAX_PATCH_CHARS,
    ranges: [],
    changed: [],
    context: [],
  };
  for (const line of lines) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (hunk) {
      const from = Number(hunk[1]);
      diff.ranges.push({ from, to: from + Number(hunk[2] ?? 1) - 1 });
      if (hunk[3].trim()) diff.context.push(hunk[3].trim());
    } else if (/^[+-]/.test(line)) diff.changed.push(line.slice(1));
    else diff.context.push(line);
  }
  return diff;
}

/** Splits code into words, strings and signs, so that only its layout is lost. */
function tokensOf(lines: string[], keepIndentation: boolean): string {
  return lines
    .flatMap((line) => [
      ...(keepIndentation ? [/^\s*/.exec(line)?.[0] ?? ''] : []),
      ...(line.match(
        /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\w+|[^\s\w]/g,
      ) ?? []),
    ])
    .filter((token) => token !== ';')
    .map((t) => (/^["'].*["']$/.test(t) ? `'${t.slice(1, -1)}'` : t))
    .join('\n')
    .replace(/,\n(?=[)\]}])/g, '');
}

/** True when the changed lines are only comments, blank lines or a different layout of the same code. */
function changesNoCode(file: ChangedFile): boolean {
  if (!parseDiff(file).complete) return false;
  // Runs of changed lines, compared one by one: a line moved past other code is a change.
  const runs: Array<{ removed: string[]; added: string[] }> = [];
  let open = false;
  for (const line of (file.patch ?? '').split('\n')) {
    const sign = line[0];
    if (sign !== '+' && sign !== '-') {
      open = false;
      continue;
    }
    if (!open) runs.push({ removed: [], added: [] });
    open = true;
    runs[runs.length - 1][sign === '+' ? 'added' : 'removed'].push(
      line.slice(1),
    );
  }
  const python = INDENTATION_MATTERS.test(file.filename);
  return (
    runs.length > 0 &&
    runs.every(({ removed, added }) => {
      const onlyComments = [removed, added].every((side) => {
        const text = side.join('\n');
        return (
          side.every((l) => !l.trim() || isComment(l.trim(), file.filename)) &&
          // An opened comment that ends elsewhere switches code off.
          text.split('/*').length === text.split('*/').length
        );
      });
      return (
        onlyComments || tokensOf(removed, python) === tokensOf(added, python)
      );
    })
  );
}

/** True when no changed file can affect the running application. `runsAnyway` tells which files a stack trace proves to be running. */
export function cannotAffectProduction(
  files: ChangedFile[],
  runsAnyway: (filename: string) => boolean = () => false,
): boolean {
  return (
    files.length > 0 &&
    files.length < MAX_LISTED_FILES &&
    files.every(
      (f) =>
        (NOT_RUN_IN_PRODUCTION.some((p) => p.test(f.filename)) &&
          !runsAnyway(f.filename)) ||
        changesNoCode(f),
    )
  );
}
