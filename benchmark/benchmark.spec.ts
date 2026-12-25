import { readFileSync } from 'fs';
import { join } from 'path';
import { ALL_CASES, TUNING_CASES, UNSEEN_CASES } from './cases';
import { commitsOf, isRight, rankCase, totalsOf } from './evaluate';
import { WHY_MISSED } from './misses';
import { checkCitations, reportInput } from './reports';
import { computeResults } from './results';
import { outdated, savedAnswers } from './run';

describe('benchmark cases', () => {
  it('has at least 30 incidents, 8 or more that no commit caused, and misleading ones', () => {
    expect(ALL_CASES.length).toBeGreaterThanOrEqual(30);
    const kinds = (kind: string) => ALL_CASES.filter((c) => c.kind === kind);
    expect(kinds('no-culprit').length).toBeGreaterThanOrEqual(8);
    expect(kinds('misleading').length).toBeGreaterThanOrEqual(8);
    expect(new Set(ALL_CASES.map((c) => c.id)).size).toBe(ALL_CASES.length);
  });

  it('labels every case consistently', () => {
    for (const c of ALL_CASES) {
      expect(c.cause === null).toBe(c.kind === 'no-culprit');
      if (c.cause) expect(c.commits.map((x) => x.id)).toContain(c.cause);
      const ids = commitsOf(c).map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('never uses an unseen case for tuning', () => {
    const work = (c: (typeof ALL_CASES)[number]) =>
      c.commits.map((x) => x.message);
    const tuned = new Set(TUNING_CASES.flatMap(work));
    expect(UNSEEN_CASES.flatMap(work).filter((m) => tuned.has(m))).toEqual([]);
  });
});

describe('scoring', () => {
  const result = rankCase(TUNING_CASES[0]);

  it('counts blame only where it belongs', () => {
    const nobody = { ...TUNING_CASES[0], cause: null };
    expect(totalsOf([result])).toMatchObject({
      rightFirst: 1,
      rightBlamed: 1,
      falseBlame: 0,
    });
    expect(totalsOf([{ ...result, case: nobody }])).toMatchObject({
      withoutCause: 1,
      falseBlame: 1,
    });
    expect(
      totalsOf([{ ...result, blamed: 'banner', listed: ['banner'] }]),
    ).toMatchObject({ rightFirst: 0, wrongBlamed: 1 });
  });

  it('finds invented references, files and hashes in a report', () => {
    const input = reportInput(result);
    const report = {
      summary: 'Broken by C1, see src/shipping/quote.ts:31.',
      probableCause: 'E7 and src/made/up.ts, commit deadbeef12, in Node.js.',
      confidence: 'high' as const,
      confidenceReason: 'r',
      citedEvidence: [{ ref: 'E1', why: 'w' }],
      suspectCommitSha: input.commits[0].sha,
      immediateFix: `Revert ${input.commits[0].sha.slice(0, 7)}`,
      followUps: [],
      severity: 'major' as const,
    };
    expect(checkCitations(report, input)).toEqual({
      refs: 3,
      realRefs: 2,
      names: 5,
      realNames: 3,
      invented: ['E7', 'src/made/up.ts', 'deadbeef12'],
    });
  });
});

describe('published numbers', () => {
  it('explains every miss, and only misses', () => {
    const missed = ALL_CASES.map((c) => rankCase(c)).filter((r) => !isRight(r));
    expect(Object.keys(WHY_MISSED).sort()).toEqual(
      missed.map((r) => r.case.id).sort(),
    );
  });

  it('are what the code produces today', () => {
    expect(outdated(computeResults(savedAnswers()))).toEqual([]);
  });

  it('match the counts in the README text', () => {
    const kinds = (kind: string) =>
      ALL_CASES.filter((c) => c.kind === kind).length;
    const readme = readFileSync(join(__dirname, '../README.md'), 'utf8');
    expect(readme).toContain(`[${ALL_CASES.length} scripted incidents]`);
    expect(readme).toContain(
      `${kinds('clear') + kinds('misleading')} caused by a commit (in ${kinds('misleading')} of them another commit looks more suspicious) and ${kinds('no-culprit')} that no commit caused`,
    );
  });
});
