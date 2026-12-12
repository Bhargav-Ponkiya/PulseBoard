import { SetMetadata } from '@nestjs/common';

export const DEMO_ALLOWED_KEY = 'demoAllowed';

/** Allows the read-only demo account to call this non-GET route (e.g. "Simulate an incident"). */
export const DemoAllowed = () => SetMetadata(DEMO_ALLOWED_KEY, true);
