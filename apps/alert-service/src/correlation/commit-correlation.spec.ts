import {
  CandidateCommit,
  keywordsOf,
  identifiersOf,
  scoreCommits,
} from './commit-correlation';
import { cannotAffectProduction } from './commit-diff';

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

  it('lists, but never names, a commit made while the error was repeating', () => {
    const ranked = scoreCommits(
      INCIDENT_AT,
      [commit('after', 3, 'src/cart/totals.ts')],
      [{ ...ERROR, began: new Date(INCIDENT_AT.getTime() - 12 * 60000) }],
    );
    expect(ranked).toMatchObject([{ commit: { sha: 'after' }, likely: false }]);
    expect(ranked[0].reasons.join()).toContain('already repeating');
  });

  it.each([
    ['a space inside a string', 'src/a.ts', '-f(" ")\n+f("")'],
    ['a number split by a comma', 'src/a.ts', '-f([1, 2])\n+f([12])'],
    ['a moved line', 'src/a.ts', '-init();\n run();\n+init();'],
    ['a private field', 'src/a.js', '-#count = 0;\n+#count = null;'],
    ['a Go pointer', 'a.go', '-*p = v\n+*p = nil'],
    ['code switched off', 'src/a.ts', '+/*\n run();\n+*/'],
    ['Python indentation', 'a.py', '-  go()\n+    go()'],
    ['a pinned package', 'requirements.txt', '-redis==4.0\n+redis==5.0'],
    ['a page under docs', 'src/docs/page.tsx', '-a()\n+b()'],
  ])('treats %s as a change', (_what, filename, patch) => {
    expect(
      cannotAffectProduction([
        { filename, patch: `@@ -1,3 +1,3 @@\n${patch}` },
      ]),
    ).toBe(false);
  });

  it('concludes nothing from a list or patch that was cut off', () => {
    const docs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        filename: `d${i}.md`,
        patch: null,
      }));
    expect(cannotAffectProduction(docs(49))).toBe(true);
    expect(cannotAffectProduction(docs(50))).toBe(false);
    const patch = `@@ -1 +1 @@\n+// ${'x'.repeat(4000)}`;
    expect(cannotAffectProduction([{ filename: 'a.ts', patch }])).toBe(false);
  });

  it('tells Java classes with the same file name apart', () => {
    const [best] = scoreCommits(
      INCIDENT_AT,
      [commit('other', 5, 'src/main/java/other/Utils.java')],
      [{ message: 'x', stack: 'at com.x.Utils.run(Utils.java:5)' }],
    );
    expect(best.likely).toBe(false);
  });

  it('matches a file at the root of a container', () => {
    const [best] = scoreCommits(
      INCIDENT_AT,
      [commit('root', 5, 'server.js')],
      [{ message: 'x', stack: 'at start (/app/server.js:5:1)' }],
    );
    expect(best.likely).toBe(true);
  });

  it('stays fast at the largest sizes the product stores', () => {
    const commits = Array.from({ length: 50 }, (_, i) => ({
      ...commit(`c${i}`, i, 'x'),
      files: Array.from({ length: 100 }, (_f, j) => ({
        filename: `src/m${i}/f${j}.ts`,
        patch: null,
      })),
    }));
    const errors = Array.from({ length: 5 }, (_, e) => ({
      message: 'x',
      stack: Array.from({ length: 450 }, (_f, i) => `a${e}${i}.ts`)
        .join(' ')
        .slice(0, 3000),
    }));
    const started = Date.now();
    scoreCommits(INCIDENT_AT, commits, errors);
    expect(Date.now() - started).toBeLessThan(1500);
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
