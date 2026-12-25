import { HELD_OUT_CASES } from './cases/held-out';
import { TUNING_CASES } from './cases/tuning';
import { isRight, rankCase, totalsOf } from './evaluate';

/** Prints the ranking results. Held-out cases show totals only, so nobody tunes on them by accident. */
function main(): void {
  const tuning = TUNING_CASES.map((c) => rankCase(c));
  console.log('tuning  ', totalsOf(tuning));
  for (const r of tuning.filter((x) => !isRight(x)))
    console.log(
      `  ${r.case.id} blamed ${r.blamed}, cause ${r.case.cause}`,
    );
  console.log(
    'tuning, no diffs',
    totalsOf(TUNING_CASES.map((c) => rankCase(c, false))),
  );
  if (process.argv.includes('--held-out'))
    console.log('held out', totalsOf(HELD_OUT_CASES.map((c) => rankCase(c))));
}

main();
