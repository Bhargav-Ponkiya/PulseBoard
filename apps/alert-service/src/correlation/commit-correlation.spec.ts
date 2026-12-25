import {
  CandidateCommit,
  keywordsOf,
  identifiersOf,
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
        commit('unrelated', 2, 'src/theme/colors.ts'),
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

  it('names no likely cause when a commit is only recent', () => {
    const ranked = scoreCommits(
      INCIDENT_AT,
      [commit('recent', 1, 'src/theme/colors.ts')],
      [{ message: 'Error: 503 from api.example', stack: null }],
    );
    expect(ranked.map((r) => [r.commit.sha, r.likely])).toEqual([
      ['recent', false],
    ]);
  });

  it('names at most one likely cause', () => {
    const ranked = scoreCommits(
      INCIDENT_AT,
      [
        commit('a', 5, 'src/cart/totals.ts'),
        commit('b', 9, 'src/cart/totals.ts'),
      ],
      [ERROR],
    );
    expect(ranked.map((r) => r.likely)).toEqual([true, false]);
  });

  it('prefers the change at the failing line over one elsewhere in the file', () => {
    const at = (sha: string, minutes: number, line: number) => ({
      ...commit(sha, minutes, 'src/cart/totals.ts'),
      files: [
        {
          filename: 'src/cart/totals.ts',
          patch: `@@ -${line},3 +${line},3 @@\n-  a();\n+  b();`,
        },
      ],
    });
    const ranked = scoreCommits(
      INCIDENT_AT,
      [at('elsewhere', 2, 200), at('failing-line', 90, 47)],
      [ERROR],
    );
    expect(ranked[0].commit.sha).toBe('failing-line');
    expect(ranked[0].likely).toBe(true);
    expect(ranked[1].reasons.join()).toContain('not near the failing line');
  });

  it('matches compiled files to their source', () => {
    const [best] = scoreCommits(
      INCIDENT_AT,
      [commit('source', 5, 'packages/shop/src/cart/totals.ts')],
      [
        {
          message: 'x',
          stack: 'at f (/app/packages/shop/dist/cart/totals.js:9:1)',
        },
      ],
    );
    expect(best.likely).toBe(true);
  });

  it('does not confuse files that only share a name', () => {
    const [index] = scoreCommits(
      INCIDENT_AT,
      [commit('root', 5, 'src/index.ts')],
      [{ message: 'x', stack: 'at f (src/cart/index.ts:9:1)' }],
    );
    expect(index.likely).toBe(false);
  });

  it('leaves out commits made after the errors began', () => {
    const began = new Date(INCIDENT_AT.getTime() - 12 * 60000);
    const shas = scoreCommits(
      INCIDENT_AT,
      [
        commit('after', 3, 'src/cart/totals.ts'),
        commit('before', 20, 'src/cart/totals.ts'),
      ],
      [{ ...ERROR, firstSeen: began }],
    ).map((r) => r.commit.sha);
    expect(shas).toEqual(['before']);
  });

  it('leaves out commits that cannot affect production', () => {
    const patch = (sha: string, filename: string, text: string | null) => ({
      ...commit(sha, 5, filename),
      files: [{ filename, patch: text }],
    });
    const ranked = scoreCommits(
      INCIDENT_AT,
      [
        patch('docs', 'docs/cart.md', null),
        patch('test', 'src/cart/totals.spec.ts', null),
        patch('comment', 'src/cart/totals.ts', '@@ -48 +48 @@\n-// a\n+// b'),
        patch(
          'layout',
          'src/cart/totals.ts',
          '@@ -48 +48 @@\n-f("a")\n+f(\'a\');',
        ),
        patch('indent', 'cart/totals.py', '@@ -48 +48 @@\n-  go()\n+    go()'),
        // Cut off: the rest may change code.
        patch(
          'long',
          'src/cart/totals.ts',
          `@@ -1,60 +1,60 @@\n${'+// c\n'.repeat(45)}`,
        ),
      ],
      [ERROR],
      10,
    );
    expect(ranked.map((r) => r.commit.sha).sort()).toEqual(['indent', 'long']);
  });

  it('ignores a name from the error that many commits contain', () => {
    const commits = ['a', 'b', 'c'].map((sha, i) =>
      commit(sha, i + 1, `src/${sha}/file.ts`, 'use tenant_id'),
    );
    const error = [{ message: 'missing tenant_id', stack: null }];
    expect(scoreCommits(INCIDENT_AT, commits, error)[0].likely).toBe(false);
    expect(
      scoreCommits(INCIDENT_AT, commits.slice(0, 1), error)[0].likely,
    ).toBe(true);
  });

  it('respects the limit', () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      commit(`c${i}`, i, 'src/cart/totals.ts'),
    );
    const ranked = scoreCommits(
      INCIDENT_AT,
      [...many, commit('weak', 600, 'src/a.ts')],
      [ERROR],
      3,
    );
    expect(ranked).toHaveLength(3);
    expect(ranked.map((r) => r.commit.sha)).not.toContain('weak');
  });

  it('keeps scores within 0 and 1', () => {
    const [best] = scoreCommits(
      INCIDENT_AT,
      [commit('x', 0, 'src/cart/totals.ts', 'price discount compute totals')],
      [{ ...ERROR, message: 'price discount compute totals failed' }],
    );
    expect(best.score).toBeLessThanOrEqual(1);
    expect(best.score).toBeGreaterThan(0.7);
  });

  it('ignores generic words as keywords', () => {
    expect([
      ...keywordsOf('TypeError: Cannot read undefined cartTotal'),
    ]).toEqual(expect.arrayContaining(['cart', 'total']));
    expect(keywordsOf('undefined error failed').size).toBe(0);
  });

  it('reads precise names from an error message', () => {
    expect([
      ...identifiersOf(
        "column order.coupon_code is missing for 'sharp' in parseQuery(...)",
      ),
    ]).toEqual(['sharp', 'coupon_code', 'parseQuery']);
  });
});
