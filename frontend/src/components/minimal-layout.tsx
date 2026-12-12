import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from './logo';

/** Centered single-column layout for auth and setup screens. */
export function MinimalLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="hairline-grid min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-8">
        <Link href="/" aria-label="PulseBoard home">
          <Logo />
        </Link>
      </header>
      <main id="main" className={`mx-auto px-4 pb-16 pt-6 sm:pt-12 ${wide ? 'max-w-2xl' : 'max-w-sm'}`}>
        {children}
      </main>
    </div>
  );
}
