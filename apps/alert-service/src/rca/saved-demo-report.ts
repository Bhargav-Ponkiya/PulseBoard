import { RcaInput, RcaReportOutput, sanitizeRca } from '@app/ai';
import saved from './saved-demo-report.data.json';

const SHA = '{{sha}}';
const SHORT_SHA = '{{sha7}}';

export interface SavedReport {
  report: RcaReportOutput;
  /** Model that wrote it, and when. */
  model: string;
  writtenOn: string;
}

/**
 * The report Gemini wrote for an earlier run of the demo simulation. Every run
 * has the same error and commit, only the commit's SHA differs, so it also
 * fits this one. Returns null for any other incident.
 */
export function savedDemoReport(input: RcaInput): SavedReport | null {
  const commit = input.commits[0];
  if (
    commit?.message !== saved.commitMessage ||
    input.evidence[0]?.message !== saved.errorMessage
  )
    return null;
  const text = JSON.stringify(saved.report)
    .replaceAll(SHA, commit.sha)
    .replaceAll(SHORT_SHA, commit.sha.slice(0, 7));
  return {
    report: sanitizeRca(JSON.parse(text) as RcaReportOutput, input),
    model: saved.model,
    writtenOn: saved.writtenOn,
  };
}
