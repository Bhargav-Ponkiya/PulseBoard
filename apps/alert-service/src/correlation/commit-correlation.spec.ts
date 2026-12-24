import {
  CandidateCommit,
  keywordsOf,
  MIN_SUSPECT_SCORE,
  scoreCommits,
} from './commit-correlation';

const INCIDENT_AT = new Date('2026-01-10T12:00:00Z');
const ERROR = {
  message: "TypeError: Cannot read properties of undefined (reading 'price')",
  stack: 'at computeTotals (src/cart/totals.ts:48:31)',
};
const commit = (
  sha: string,
  minutesBefore: number,
  filename: string,
  message = 'chore',
): CandidateCommit => ({
  sha,
  message,
  author: 'dev',
  committedAt: new Date(INCIDENT_AT.getTime() - minutesBefore * 60000),
  files: [{ filename, patch: null }],
});

describe('scoreCommits', () => {
  it('ranks a commit that touched the failing file above a newer unrelated one', () => {
    const ranked = scoreCommits(
      INCIDENT_AT,
      [
        commit('unrelated', 2, 'docs/readme.md'),
        commit('culprit', 40, 'src/cart/totals.ts', 'change price lookup'),
      ],
      [ERROR],
    );
    expect(ranked[0].commit.sha).toBe('culprit');
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ranked[0].reasons.join(' ')).toContain('src/cart/totals.ts');
  });

  it('gives a file in the same directory less credit than the failing file', () => {
    const [exact] = scoreCommits(
      INCIDENT_AT,
      [commit('a', 10, 'src/cart/totals.ts')],
      [ERROR],
    );
    const [near] = scoreCommits(
      INCIDENT_AT,
      [commit('b', 10, 'src/cart/coupons.ts')],
      [ERROR],
    );
    expect(exact.score).toBeGreaterThan(near.score);
  });

  it('never blames a commit made after the incident or outside the window', () => {
    expect(
      scoreCommits(
        INCIDENT_AT,
        [
          commit('future', -5, 'src/cart/totals.ts'),
          commit('ancient', 49 * 60, 'src/cart/totals.ts'),
        ],
        [ERROR],
      ),
    ).toEqual([]);
  });

  it('drops weak candidates and respects the limit', () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      commit(`c${i}`, i, 'src/cart/totals.ts'),
    );
    const ranked = scoreCommits(
      INCIDENT_AT,
      [...many, commit('weak', 600, 'docs/a.md')],
      [ERROR],
      3,
    );
    expect(ranked).toHaveLength(3);
    expect(ranked.every((r) => r.score >= MIN_SUSPECT_SCORE)).toBe(true);
  });

  it('keeps scores within 0 and 1', () => {
    const [best] = scoreCommits(
      INCIDENT_AT,
      [commit('x', 0, 'src/cart/totals.ts', 'price discount compute totals')],
      [{ ...ERROR, message: 'price discount compute totals failed' }],
    );
    expect(best.score).toBeLessThanOrEqual(1);
    expect(best.score).toBeGreaterThan(0.9);
  });

  it('ignores generic words as keywords', () => {
    expect([
      ...keywordsOf('TypeError: Cannot read undefined cartTotal'),
    ]).toEqual(expect.arrayContaining(['cart', 'total']));
    expect(keywordsOf('undefined error failed').size).toBe(0);
  });
});
