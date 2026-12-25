import { Totals } from './evaluate';
import { ReportTotals, Results } from './results';

const of = (n: number, total: number) => `${n} of ${total}`;

/** Renders the results section of the README. */
export function renderReadme({
  ranking,
  before,
  reports,
  misses,
}: Results): string {
  const { heldOut, independent, tuning, unseenWithoutDiffs: noDiffs } = ranking;
  const row = (
    label: string,
    key: 'rightFirst' | 'rightInTop3' | 'falseBlame' | 'wrongBlamed',
  ) => {
    const total = (t: Totals) =>
      key === 'falseBlame' ? t.withoutCause : t.withCause;
    const cell = (t: Totals, old: typeof before.heldOut) =>
      `**${of(t[key], total(t))}** (was ${old[key]})`;
    return `| ${label} | ${cell(heldOut, before.heldOut)} | ${cell(independent, before.independent)} | ${of(tuning[key], total(tuning))} |`;
  };
  const reportRow = (
    label: string,
    key: 'rightBlamed' | 'falseBlame' | 'wrongBlamed',
  ) => {
    const cell = (t: ReportTotals) =>
      of(t[key], key === 'falseBlame' ? t.withoutCause : t.withCause);
    return `| ${label} | **${cell(reports.heldOut)}** | **${cell(reports.independent)}** | ${cell(reports.tuning)} |`;
  };
  const invented =
    reports.refs + reports.names - reports.realRefs - reports.realNames;
  const reportMisses = reports.misses.filter(
    (r) => !misses.some((m) => m.id === r.id),
  );
  return [
    `| Ranking, in code | Held out (${heldOut.cases}) | Independent (${independent.cases}) | Tuning (${tuning.cases}) |`,
    '|---|---|---|---|',
    row('Right commit first', 'rightFirst'),
    row('Right commit in the top 3', 'rightInTop3'),
    row('Innocent commit blamed when none was at fault', 'falseBlame'),
    row('Wrong commit blamed when another was at fault', 'wrongBlamed'),
    '',
    '"Was" is the ranking before this benchmark existed (commit `5991920`), on the same incidents.',
    '',
    `| AI report (\`${reports.model}\`, ${reports.writtenOn}) | Held out | Independent | Tuning |`,
    '|---|---|---|---|',
    reportRow('Named the right commit', 'rightBlamed'),
    reportRow('Blamed an innocent commit when none was at fault', 'falseBlame'),
    reportRow(
      'Blamed the wrong commit when another was at fault',
      'wrongBlamed',
    ),
    '',
    `**Citations that are real:** ${of(reports.realRefs, reports.refs)} references (E1, C2) and ${of(reports.realNames, reports.names)} file names and commit hashes, over all ${ranking.unseen.cases + tuning.cases} reports${invented === 0 ? '' : `; ${invented} did not exist`}. Real means that it exists in the evidence, not that it proves the point.`,
    '',
    `**Without diffs**, when PulseBoard can't read the repository on GitHub, the ranking is clearly worse. On the ${noDiffs.cases} held-out and independent incidents: right commit first ${of(noDiffs.rightFirst, noDiffs.withCause)}, wrong commit blamed ${of(noDiffs.wrongBlamed, noDiffs.withCause)}, innocent commit blamed ${of(noDiffs.falseBlame, noDiffs.withoutCause)}.`,
    '',
    '**Where the ranking fails, and why:**',
    '',
    '| Case | What happened | Result | Why | AI report |',
    '|---|---|---|---|---|',
    ...misses.map(
      (m) =>
        `| ${m.id} | ${m.title}. ${m.truth} | ${m.blamed ? 'Wrong commit' : 'Named nobody'} | ${m.why} | ${m.reportRight ? 'Got it' : 'Missed too'} |`,
    ),
    ...(reportMisses.length === 0
      ? []
      : [
          '',
          '**Where only the AI report fails:**',
          '',
          ...reportMisses.map(
            (m) =>
              `- ${m.id}, ${m.title}: ${m.named ? `it blamed "${m.named}"` : 'it named no commit'}. ${m.truth}`,
          ),
        ]),
    '',
    'H is held out, B independent, T tuning.',
  ].join('\n');
}
