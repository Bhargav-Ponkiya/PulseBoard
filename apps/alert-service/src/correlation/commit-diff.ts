/** Patches are stored up to this many lines, so a longer one is only partly known. */
export const MAX_PATCH_LINES = 40;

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
  /\.(md|mdx|rst|txt)$/i,
  /(^|\/)(tests?|__tests__|e2e|spec|docs|\.github)\//,
  /\.(spec|test|e2e-spec|int-spec)\.\w+$/,
  /_test\.go$/,
  /(^|\/)test_\w+\.py$/,
  /(^|\/)LICENSE$/,
];
const COMMENT = /^(\/\/|\/\*|\*|#(?!include|define|if|\[)|<!--|--\s)/;
/** Files where indentation is part of the meaning. */
const INDENTATION_MATTERS = /\.(py|ya?ml)$/;

/** Reads a unified diff. */
export function parseDiff(file: ChangedFile): FileDiff {
  const lines = file.patch?.split('\n') ?? [];
  const diff: FileDiff = {
    filename: file.filename,
    complete: file.patch !== null && lines.length < MAX_PATCH_LINES,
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

/** True when the changed lines are only comments, blank lines or a different layout of the same code. */
function changesNoCode(file: ChangedFile): boolean {
  const diff = parseDiff(file);
  if (!diff.complete || diff.changed.length === 0) return false;
  if (diff.changed.every((l) => !l.trim() || COMMENT.test(l.trim())))
    return true;
  const side = (marker: string) =>
    (file.patch ?? '')
      .split('\n')
      .filter((l) => l.startsWith(marker))
      .map((l) => l.slice(1))
      .map((l) =>
        INDENTATION_MATTERS.test(file.filename)
          ? l.trimEnd()
          : l.replace(/[\s;,]/g, ''),
      )
      .join('')
      .replace(/["'`]/g, "'");
  return side('+') === side('-');
}

/** True when no changed file can affect the running application. */
export function cannotAffectProduction(files: ChangedFile[]): boolean {
  return (
    files.length > 0 &&
    files.every(
      (f) =>
        NOT_RUN_IN_PRODUCTION.some((p) => p.test(f.filename)) ||
        changesNoCode(f),
    )
  );
}
