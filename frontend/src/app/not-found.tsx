import { ButtonLink } from '@/components/ui';
import { MinimalLayout } from '@/components/minimal-layout';

export default function NotFound() {
  return (
    <MinimalLayout>
      <p className="eyebrow">404</p>
      <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">This page does not exist</h1>
      <p className="mt-2 text-sm text-ink-2">The link may be old, or the incident may belong to another project.</p>
      <div className="mt-6 flex gap-2">
        <ButtonLink href="/" variant="primary">
          Go home
        </ButtonLink>
        <ButtonLink href="/app">Dashboard</ButtonLink>
      </div>
    </MinimalLayout>
  );
}
