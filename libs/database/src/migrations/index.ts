import { InitialSchema1700000000000 } from './1700000000000-InitialSchema';
import { PulseboardV21765500000000 } from './1765500000000-PulseboardV2';
import { UserCountry1766600000000 } from './1766600000000-UserCountry';
import { McpTokens1766700000000 } from './1766700000000-McpTokens';

/** Every migration, in order. Listed explicitly so webpack bundles include them. */
export const MIGRATIONS = [
  InitialSchema1700000000000,
  PulseboardV21765500000000,
  UserCountry1766600000000,
  McpTokens1766700000000,
];
