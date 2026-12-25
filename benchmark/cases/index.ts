import { HELD_OUT_CASES } from './held-out';
import { INDEPENDENT_CASES } from './independent';
import { TUNING_CASES } from './tuning';

export { HELD_OUT_CASES, INDEPENDENT_CASES, TUNING_CASES };
/** Everything the ranking was never tuned on. */
export const UNSEEN_CASES = [...HELD_OUT_CASES, ...INDEPENDENT_CASES];
export const ALL_CASES = [...UNSEEN_CASES, ...TUNING_CASES];
