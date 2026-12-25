import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

// Kept in the repo, so a build never depends on Google Fonts answering.
const sans = localFont({ src: './fonts/inter-latin.woff2', weight: '100 900', variable: '--font-sans', display: 'swap' });
const display = localFont({ src: './fonts/inter-tight-latin.woff2', weight: '100 900', variable: '--font-display', display: 'swap' });
const mono = localFont({ src: './fonts/jetbrains-mono-latin.woff2', weight: '100 800', variable: '--font-mono', display: 'swap' });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const description =
  'Open-source incident correlation. When errors spike, PulseBoard opens one incident, links it to the commit that likely caused it and to similar past errors, and writes an evidence-cited root-cause report.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: 'PulseBoard: from error spike to root cause', template: '%s · PulseBoard' },
  description,
  applicationName: 'PulseBoard',
  openGraph: {
    type: 'website',
    title: 'PulseBoard: from error spike to root cause',
    description,
    siteName: 'PulseBoard',
  },
  twitter: { card: 'summary_large_image', title: 'PulseBoard', description },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#0a0a0c',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-signal focus:px-3 focus:py-2 focus:text-canvas"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
