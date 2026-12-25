import { HELD_OUT_CASES } from './cases';
import { Results } from './results';

/** Renders the results section of the README. */
export function renderReadme({
  ranking,
  before,
  reports,
  misses,
}: Results): string {
  const { heldOut, tuning, heldOutWithoutDiffs: noDiffs } = ranking;
  const of = (n: number, total: number) => `${n} of ${total}`;
  const invented =
    reports.refs + reports.names - reports.realRefs - reports.realNames;
  const failures = misses.map(
    (m) =>
      `| ${m.id} | ${m.title}. ${m.truth} | ${m.why} | ${m.reportRight ? 'Got it' : 'Missed too'} |`,
  );
  const reportMisses = reports.misses.filter(
    (r) => !misses.some((m) => m.id === r.id),
  );
  return [
    `| Ranking, in code | Held out (${heldOut.cases}) | Same cases, old ranking | Tuning set (${tuning.cases}) |`,
    '|---|---|---|---|',
    `| Right commit first | **${of(heldOut.rightFirst, heldOut.withCause)}** | ${of(before.rightFirst, heldOut.withCause)} | ${of(tuning.rightFirst, tuning.withCause)} |`,
    `| Right commit in the top 3 | **${of(heldOut.rightInTop3, heldOut.withCause)}** | ${of(before.rightInTop3, heldOut.withCause)} | ${of(tuning.rightInTop3, tuning.withCause)} |`,
    `| Innocent commit blamed when none was at fault | **${of(heldOut.falseBlame, heldOut.withoutCause)}** | ${of(before.falseBlame, heldOut.withoutCause)} | ${of(tuning.falseBlame, tuning.withoutCause)} |`,
    `| Wrong commit blamed when another was at fault | **${of(heldOut.wrongBlamed, heldOut.withCause)}** | ${of(before.wrongBlamed, heldOut.withCause)} | ${of(tuning.wrongBlamed, tuning.withCause)} |`,
    '',
    `| AI report (\`${reports.model}\`, ${reports.writtenOn}) | Held out | Tuning set |`,
    '|---|---|---|',
    `| Named the right commit | **${of(reports.heldOut.rightBlamed, reports.heldOut.withCause)}** | ${of(reports.tuning.rightBlamed, reports.tuning.withCause)} |`,
    `| Blamed an innocent commit when none was at fault | **${of(reports.heldOut.falseBlame, reports.heldOut.withoutCause)}** | ${of(reports.tuning.falseBlame, reports.tuning.withoutCause)} |`,
    `| Blamed the wrong commit when another was at fault | **${of(reports.heldOut.wrongBlamed, reports.heldOut.withCause)}** | ${of(reports.tuning.wrongBlamed, reports.tuning.withCause)} |`,
    '',
    `**Citations that are real:** ${of(reports.realRefs, reports.refs)} references (E1, C2) and ${of(reports.realNames, reports.names)} file names and commit hashes, over all ${heldOut.cases + tuning.cases} reports${invented === 0 ? '' : `; ${invented} did not exist`}. Real means that it exists in the evidence, not that it proves the point.`,
    '',
    `**Without diffs**, when PulseBoard can't read the repository on GitHub, the ranking is worse. Held out: right commit first ${of(noDiffs.rightFirst, noDiffs.withCause)}, innocent commit blamed ${of(noDiffs.falseBlame, noDiffs.withoutCause)}, wrong commit blamed ${of(noDiffs.wrongBlamed, noDiffs.withCause)}.`,
    '',
    heldOut.wrongBlamed +
      heldOut.falseBlame +
      tuning.wrongBlamed +
      tuning.falseBlame ===
    0
      ? '**Where the ranking fails.** In each of these it named nobody:'
      : '**Where the ranking fails.** It named nobody, or the wrong commit:',
    '',
    '| Case | What happened | Why it was missed | AI report |',
    '|---|---|---|---|',
    ...failures,
    ...(reportMisses.length === 0
      ? []
      : [
          '',
          '**Where only the AI report fails:**',
          '',
          ...reportMisses.map(
            (m) =>
              `- ${m.id}, ${m.title.toLowerCase()}: ${m.named ? `it blamed "${m.named}"` : 'it named no commit'}. ${m.truth}`,
          ),
        ]),
    '',
    `Cases starting with H are held out (${HELD_OUT_CASES[0].id} to ${HELD_OUT_CASES[HELD_OUT_CASES.length - 1].id}).`,
  ].join('\n');
}
