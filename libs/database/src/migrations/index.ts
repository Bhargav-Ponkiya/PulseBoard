import { InitialSchema1700000000000 } from './1700000000000-InitialSchema';
import { PulseboardV21765500000000 } from './1765500000000-PulseboardV2';

/** Every migration, in order. Listed explicitly so webpack bundles include them. */
export const MIGRATIONS = [
  InitialSchema1700000000000,
  PulseboardV21765500000000,
];
