import { RcaInput, savedEmbedding } from '@app/ai';
import {
  demoEmbeddingTexts,
  SIMULATED_COMMIT,
  SIMULATED_ERROR,
} from '../../../api-gateway/src/demo/demo-scenario';
import { savedDemoReport } from './saved-demo-report';

const sha = 'ab12cd3'.padEnd(40, '0');
const simulated: RcaInput = {
  incident: {
    title: 't',
    service: 'checkout-api',
    source: 'error_rate',
    startedAt: '2026-01-01T00:00:00Z',
    errorCount: 17,
    signalSummary: 'x',
  },
  evidence: [
    {
      ref: 'E1',
      level: 'error',
      message: SIMULATED_ERROR.split('\n')[0],
      count: 17,
      firstSeen: '2026-01-01T00:00:00Z',
      stack: null,
    },
  ],
  commits: [
    {
      ref: 'C1',
      sha,
      message: SIMULATED_COMMIT.message,
      author: SIMULATED_COMMIT.author,
      minutesBeforeIncident: 3,
      score: 0.99,
      likely: true,
      reasons: [],
      files: [],
      diffExcerpt: null,
    },
  ],
  similar: [],
};

/** These fail when the demo scenario changes without renewing its saved AI output. */
describe('saved demo output', () => {
  it('fits the current simulation and names this run’s commit', () => {
    const saved = savedDemoReport(simulated);
    expect(saved?.report.suspectCommitSha).toBe(sha);
    expect(saved?.report.probableCause).toContain('ab12cd3');
    expect(saved?.report.citedEvidence.map((c) => c.ref)).toEqual(['E1', 'C1']);
    expect(JSON.stringify(saved)).not.toContain('{{');
  });

  it('is not used for any other incident', () => {
    expect(savedDemoReport({ ...simulated, commits: [] })).toBeNull();
    expect(
      savedDemoReport({
        ...simulated,
        evidence: [{ ...simulated.evidence[0], message: 'other' }],
      }),
    ).toBeNull();
  });

  it('has vectors for both demo errors', () => {
    for (const text of demoEmbeddingTexts())
      expect(savedEmbedding(text, 'gemini-embedding-2')).toHaveLength(768);
    expect(savedEmbedding('other', 'gemini-embedding-2')).toBeNull();
  });
});
