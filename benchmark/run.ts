import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { renderReadme } from './readme';
import { computeResults, Results } from './results';
import { SavedAnswers } from './reports';

const root = join(__dirname, '..');
const README = join(root, 'README.md');
/** Read by the website's accuracy page. */
const DATA = join(root, 'frontend/src/data/accuracy.json');
const MARKS =
  /(<!-- benchmark:start[^>]*-->\n)[\s\S]*?(<!-- benchmark:end -->)/;

const read = (path: string) =>
  readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/** Reads the saved AI reports. */
export function savedAnswers(): SavedAnswers {
  return JSON.parse(
    readFileSync(join(__dirname, 'ai-answers.json'), 'utf8'),
  ) as SavedAnswers;
}

/** The published files as they should be for these results. */
export function published(results: Results): Array<[string, string]> {
  const readme = read(README);
  if (!MARKS.test(readme)) throw new Error('README.md has no benchmark marks');
  return [
    [
      README,
      readme.replace(
        MARKS,
        (_all, start: string, end: string) =>
          `${start}\n${renderReadme(results)}\n\n${end}`,
      ),
    ],
    [DATA, `${JSON.stringify(results, null, 2)}\n`],
  ];
}

/** Published files that say something else than these results. */
export function outdated(results: Results): string[] {
  return published(results)
    .filter(([path, text]) => !existsSync(path) || read(path) !== text)
    .map(([path]) => path);
}

/**
 * Reproduces the published accuracy numbers without calling a model, and fails
 * if the README or the website says something else. `--write` updates them.
 */
function main(): void {
  const results = computeResults(savedAnswers());
  console.log(renderReadme(results));
  if (process.argv.includes('--write')) {
    for (const [path, text] of published(results)) writeFileSync(path, text);
    console.log('\nREADME.md and the accuracy page are up to date.');
    return;
  }
  const old = outdated(results);
  if (old.length === 0) {
    console.log('\nThese are the published numbers.');
    return;
  }
  console.error(
    `\nOut of date: ${old.join(', ')}\nRun: npm run benchmark -- --write`,
  );
  process.exit(1);
}

if (require.main === module) main();
