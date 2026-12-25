import { ALL_CASES, HELD_OUT_CASES, TUNING_CASES } from './cases';
import { CaseResult, isRight, rankCase, Totals, totalsOf } from './evaluate';
import { WHY_MISSED } from './misses';
import {
  blamedByReport,
  checkCitations,
  questionId,
  reportInput,
  SavedAnswers,
} from './reports';

/** How often the AI report named the right commit, or rightly none. */
export interface ReportTotals {
  withCause: number;
  withoutCause: number;
  rightBlamed: number;
  wrongBlamed: number;
  falseBlame: number;
}

export interface Miss {
  id: string;
  heldOut: boolean;
  title: string;
  truth: string;
  why: string;
  /** Whether the AI report got this one right. */
  reportRight: boolean;
}

export interface ReportMiss {
  id: string;
  heldOut: boolean;
  title: string;
  truth: string;
  /** Message of the commit the report named, or null. */
  named: string | null;
}

/** The ranking before this benchmark, on the held-out cases: `npm run benchmark` at commit 5991920. */
const BEFORE = {
  rightFirst: 4,
  rightInTop3: 5,
  falseBlame: 6,
  wrongBlamed: 8,
};

/** Everything that is published. */
export interface Results {
  ranking: { heldOut: Totals; tuning: Totals; heldOutWithoutDiffs: Totals };
  before: typeof BEFORE;
  reports: {
    model: string;
    writtenOn: string;
    heldOut: ReportTotals;
    tuning: ReportTotals;
    refs: number;
    realRefs: number;
    names: number;
    realNames: number;
    misses: ReportMiss[];
  };
  misses: Miss[];
}

function reportTotals(
  results: CaseResult[],
  blamed: (r: CaseResult) => string | null,
): ReportTotals {
  const { withCause, withoutCause, rightBlamed, wrongBlamed, falseBlame } =
    totalsOf(results.map((r) => ({ ...r, blamed: blamed(r) })));
  return { withCause, withoutCause, rightBlamed, wrongBlamed, falseBlame };
}

/** Runs the ranking on every case and scores the saved AI reports. Makes no AI call. */
export function computeResults(saved: SavedAnswers): Results {
  const ranked = new Map(ALL_CASES.map((c) => [c.id, rankCase(c)]));
  const of = (cases: typeof ALL_CASES) =>
    cases.map((c) => ranked.get(c.id) as CaseResult);
  const all = of(ALL_CASES);
  const heldOut = (r: CaseResult) => HELD_OUT_CASES.includes(r.case);

  const reports = new Map(
    all.map((result) => {
      const input = reportInput(result);
      const answer = saved.answers[result.case.id];
      if (answer?.asked !== questionId(input))
        throw new Error(
          `The saved AI report for ${result.case.id} answers an older question. Run: npm run benchmark:ai -- --country=XX`,
        );
      return [
        result.case.id,
        {
          blamed: blamedByReport(answer.report, result),
          citations: checkCitations(answer.report, input),
        },
      ];
    }),
  );
  const reportOf = (r: CaseResult) => {
    const report = reports.get(r.case.id);
    if (!report) throw new Error(`No report for ${r.case.id}`);
    return report;
  };
  const sum = (key: 'refs' | 'realRefs' | 'names' | 'realNames') =>
    all.reduce((n, r) => n + reportOf(r).citations[key], 0);
  const reportRight = (r: CaseResult) => reportOf(r).blamed === r.case.cause;
  const summary = (r: CaseResult) => ({
    id: r.case.id,
    heldOut: heldOut(r),
    title: r.case.title,
    truth: r.case.truth,
  });

  return {
    ranking: {
      heldOut: totalsOf(of(HELD_OUT_CASES)),
      tuning: totalsOf(of(TUNING_CASES)),
      heldOutWithoutDiffs: totalsOf(
        HELD_OUT_CASES.map((c) => rankCase(c, false)),
      ),
    },
    before: BEFORE,
    reports: {
      model: saved.model,
      writtenOn: saved.writtenOn,
      heldOut: reportTotals(of(HELD_OUT_CASES), (r) => reportOf(r).blamed),
      tuning: reportTotals(of(TUNING_CASES), (r) => reportOf(r).blamed),
      refs: sum('refs'),
      realRefs: sum('realRefs'),
      names: sum('names'),
      realNames: sum('realNames'),
      misses: all
        .filter((r) => !reportRight(r))
        .map((r) => ({
          ...summary(r),
          named:
            r.ranked.find((x) => x.commit.id === reportOf(r).blamed)?.commit
              .message ?? null,
        })),
    },
    misses: all
      .filter((r) => !isRight(r))
      .map((r) => ({
        ...summary(r),
        why: WHY_MISSED[r.case.id] ?? 'Not explained yet.',
        reportRight: reportRight(r),
      }))
      .sort((a, b) => Number(b.heldOut) - Number(a.heldOut)),
  };
}
