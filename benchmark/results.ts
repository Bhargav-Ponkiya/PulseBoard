import {
  ALL_CASES,
  HELD_OUT_CASES,
  INDEPENDENT_CASES,
  TUNING_CASES,
  UNSEEN_CASES,
} from './cases';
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
  set: CaseSet;
  title: string;
  truth: string;
  why: string;
  /** Message of the commit that was wrongly blamed, or null when none was named. */
  blamed: string | null;
  /** Whether the AI report got this one right. */
  reportRight: boolean;
}

export interface ReportMiss {
  id: string;
  set: CaseSet;
  title: string;
  truth: string;
  /** Message of the commit the report named, or null. */
  named: string | null;
}

/**
 * The ranking before this benchmark, from commit 5991920, on the same cases.
 * There, `npm run benchmark` prints the held-out figures; the independent cases
 * were added later and scored with that commit's ranking on 2026-12-25.
 */
const BEFORE = {
  heldOut: { rightFirst: 4, rightInTop3: 5, falseBlame: 6, wrongBlamed: 8 },
  independent: { rightFirst: 1, rightInTop3: 6, falseBlame: 4, wrongBlamed: 7 },
};

type CaseSet = 'held out' | 'independent' | 'tuning';

/** Everything that is published. */
export interface Results {
  ranking: {
    /** Held out and independent together. */
    unseen: Totals;
    heldOut: Totals;
    independent: Totals;
    tuning: Totals;
    unseenWithoutDiffs: Totals;
  };
  before: typeof BEFORE;
  reports: {
    model: string;
    writtenOn: string;
    unseen: ReportTotals;
    heldOut: ReportTotals;
    independent: ReportTotals;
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
  const setOf = (r: CaseResult): CaseSet =>
    HELD_OUT_CASES.includes(r.case)
      ? 'held out'
      : INDEPENDENT_CASES.includes(r.case)
        ? 'independent'
        : 'tuning';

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
    set: setOf(r),
    title: r.case.title,
    truth: r.case.truth,
  });

  return {
    ranking: {
      heldOut: totalsOf(of(HELD_OUT_CASES)),
      tuning: totalsOf(of(TUNING_CASES)),
      unseen: totalsOf(of(UNSEEN_CASES)),
      independent: totalsOf(of(INDEPENDENT_CASES)),
      unseenWithoutDiffs: totalsOf(UNSEEN_CASES.map((c) => rankCase(c, false))),
    },
    before: BEFORE,
    reports: {
      model: saved.model,
      writtenOn: saved.writtenOn,
      unseen: reportTotals(of(UNSEEN_CASES), (r) => reportOf(r).blamed),
      independent: reportTotals(
        of(INDEPENDENT_CASES),
        (r) => reportOf(r).blamed,
      ),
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
        blamed: r.ranked.find((x) => x.likely)?.commit.message ?? null,
        reportRight: reportRight(r),
      })),
  };
}
