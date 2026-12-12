import type { Metadata } from 'next';
import { SessionGuard } from '@/components/session-guard';
import { WakeGate } from '@/components/wake-gate';

export const metadata: Metadata = { title: 'Dashboard', robots: { index: false } };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WakeGate>
      <SessionGuard>{children}</SessionGuard>
    </WakeGate>
  );
}
