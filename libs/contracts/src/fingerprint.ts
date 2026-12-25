import { createHash } from 'crypto';

const PATTERNS: Array<[RegExp, string]> = [
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>'],
  [/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '<email>'],
  [/https?:\/\/[^\s"')]+/g, '<url>'],
  [/\b0x[0-9a-f]+\b/gi, '<hex>'],
  [/\b[0-9a-f]{12,}\b/gi, '<hex>'],
  [/(["'`])(?:(?!\1).){1,200}\1/g, '<str>'],
  [/\b\d+(\.\d+)?(ms|s|kb|mb|gb|%)?\b/gi, '<n>'],
];

/**
 * Normalises a log message so that occurrences of the same error share one
 * fingerprint: ids, numbers, quoted values and URLs become placeholders, and
 * only the first line (the error, not the stack) is kept. Line numbers in
 * `file.ts:48:31` style locations are kept because they identify the error.
 */
export function normalizeMessage(message: string): string {
  const firstLine = message.split('\n')[0].trim().slice(0, 500);
  const locations: string[] = [];
  const withoutLocations = firstLine.replace(
    /[\w./-]+\.(?:ts|tsx|js|jsx|mjs|py|go|java|rb|cs|php)(?::\d+){0,2}/g,
    (loc) => {
      locations.push(loc);
      return `<loc${locations.length - 1}>`;
    },
  );
  let normalized = withoutLocations;
  for (const [pattern, replacement] of PATTERNS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized
    .replace(/<loc(\d+)>/g, (_m, i: string) => locations[Number(i)] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable 16-hex-character fingerprint for a log message within a service. */
export function fingerprintMessage(service: string, message: string): string {
  return createHash('sha1')
    .update(`${service}\u0000${normalizeMessage(message)}`)
    .digest('hex')
    .slice(0, 16);
}

/** Extracts source file paths (e.g. `src/cart/totals.ts`) mentioned in a message or stack. */
export function extractFilePaths(text: string): string[] {
  const found = new Set<string>();
  const re =
    /((?:[\w@.-]+\/)*[\w@.-]+\.(?:ts|tsx|js|jsx|mjs|py|go|java|rb|cs|php))(?::\d+){0,2}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const path = match[1].replace(/^\.?\//, '');
    if (!path.includes('node_modules')) found.add(path);
  }
  return [...found];
}

/** A place in the source code named by a stack trace. */
export interface StackFrame {
  path: string;
  line: number | null;
}

/**
 * Extracts source locations in the order they appear, without library code and
 * repeats. Understands `file.ts:48:31`, Python's `File "x.py", line 48` and
 * Java's `com.acme.Invoice.total(Invoice.java:91)`.
 */
export function extractStackFrames(text: string): StackFrame[] {
  const re =
    /((?:[\w@.-]+\/)*[\w@.-]+\.(?:ts|tsx|js|jsx|mjs|py|go|java|rb|cs|php))\b(?::(\d+)|", line (\d+))?/g;
  const frames = new Map<string, StackFrame>();
  for (const m of text.matchAll(re)) {
    if (/node_modules|site-packages/.test(m[1])) continue;
    const line = m[2] || m[3] ? Number(m[2] ?? m[3]) : null;
    let path = m[1].replace(/^\.?\//, '');
    // Most containers keep the project in /app, which is not part of its paths.
    if (text[m.index - 1] === '/') path = path.replace(/^app\//, '');
    if (path.endsWith('.java') && !path.includes('/')) {
      const owner = /((?:\w+\.)+)\w+(?:\$\w+)*\.[\w$<>]+\($/.exec(
        text.slice(Math.max(0, m.index - 200), m.index),
      );
      if (owner) path = owner[1].replaceAll('.', '/') + path;
    }
    frames.set(`${path}:${line}`, { path, line });
  }
  return [...frames.values()];
}
