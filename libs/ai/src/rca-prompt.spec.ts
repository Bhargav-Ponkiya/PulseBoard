import {
  buildMockRca,
  buildRcaPrompt,
  RCA_SYSTEM_PROMPT,
  RcaInput,
  RcaReportOutput,
  rcaReportSchema,
  sanitizeRca,
} from './rca-prompt';

const SHA = 'a'.repeat(40);
const input: RcaInput = {
  incident: {
    title: 'checkout-api: TypeError',
    service: 'checkout-api',
    source: 'error_rate',
    startedAt: '2026-01-10T12:00:00Z',
    errorCount: 5,
    signalSummary: '5 errors in 60s (threshold 5)',
  },
  evidence: [
    {
      ref: 'E1',
      level: 'error',
      message: "Cannot read 'price'",
      count: 5,
      firstSeen: '2026-01-10T11:59:00Z',
      stack: 'at computeTotals\n  (src/cart/totals.ts:48)',
    },
  ],
  commits: [
    {
      ref: 'C1',
      sha: SHA,
      message: 'change totals',
      author: 'dev',
      minutesBeforeIncident: 3,
      score: 0.9,
      likely: true,
      reasons: ['changed src/cart/totals.ts'],
      files: ['src/cart/totals.ts'],
      diffExcerpt: '-old\n+new',
    },
  ],
  similar: [],
};
const report = (over: Partial<RcaReportOutput> = {}): RcaReportOutput => ({
  summary: 's',
  probableCause: 'p',
  confidence: 'high',
  confidenceReason: 'r',
  citedEvidence: [{ ref: 'E1', why: 'w' }],
  suspectCommitSha: SHA,
  immediateFix: 'f',
  followUps: [],
  severity: 'major',
  ...over,
});

describe('RCA prompt', () => {
  it('gives the model every ref, the stack, the diff and the full sha', () => {
    const prompt = buildRcaPrompt(input);
    for (const part of ['[E1]', '[C1]', SHA, 'src/cart/totals.ts:48', '+new'])
      expect(prompt).toContain(part);
    expect(prompt).toContain('SIMILAR PAST INCIDENTS');
    expect(prompt).toContain('- none found');
  });

  it('says so when there is no evidence, and bounds oversized input', () => {
    expect(buildRcaPrompt({ ...input, evidence: [], commits: [] })).toContain(
      '- none collected',
    );
    const huge = buildRcaPrompt({
      ...input,
      evidence: [{ ...input.evidence[0], message: 'x'.repeat(50000) }],
      commits: [{ ...input.commits[0], diffExcerpt: 'y'.repeat(50000) }],
    });
    expect(huge.length).toBeLessThan(5000);
  });

  it('tells the model whether code found a likely cause', () => {
    expect(buildRcaPrompt(input)).toContain('C1 has evidence linking it');
    expect(
      buildRcaPrompt({
        ...input,
        commits: [{ ...input.commits[0], likely: false }],
      }),
    ).toContain('no commit has enough evidence');
  });

  it('instructs the model to stay inside the evidence', () => {
    expect(RCA_SYSTEM_PROMPT).toMatch(/ONLY the evidence/);
  });
});

describe('sanitizeRca', () => {
  it('drops invented refs and commits', () => {
    const clean = sanitizeRca(
      report({
        citedEvidence: [
          { ref: ' e1 ', why: 'real' },
          { ref: 'C9', why: 'invented' },
        ],
        suspectCommitSha: 'b'.repeat(40),
      }),
      input,
    );
    expect(clean.citedEvidence).toEqual([{ ref: 'E1', why: 'real' }]);
    expect(clean.suspectCommitSha).toBeNull();
  });

  it('expands a short sha to the full candidate sha', () => {
    expect(
      sanitizeRca(report({ suspectCommitSha: 'aaaaaaa' }), input)
        .suspectCommitSha,
    ).toBe(SHA);
  });

  it('does not treat an empty sha as a match', () => {
    expect(
      sanitizeRca(report({ suspectCommitSha: '' }), input).suspectCommitSha,
    ).toBeNull();
  });

  it('lowers high confidence when nothing valid is cited', () => {
    expect(
      sanitizeRca(report({ citedEvidence: [{ ref: 'Z1', why: '' }] }), input)
        .confidence,
    ).toBe('medium');
  });
});

describe('mock report', () => {
  it('names no commit when code found no likely cause', () => {
    const { suspectCommitSha, probableCause } = buildMockRca({
      ...input,
      commits: [{ ...input.commits[0], likely: false }],
    });
    expect(suspectCommitSha).toBeNull();
    expect(probableCause).toContain('does not point at a specific change');
  });

  it('matches the schema with and without evidence', () => {
    expect(rcaReportSchema.safeParse(buildMockRca(input)).success).toBe(true);
    expect(
      rcaReportSchema.safeParse(
        buildMockRca({ ...input, evidence: [], commits: [] }),
      ).success,
    ).toBe(true);
  });
});
