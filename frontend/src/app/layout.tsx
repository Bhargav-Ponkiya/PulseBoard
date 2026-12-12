import type { Metadata, Viewport } from 'next';
import { Inter, Inter_Tight, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const display = Inter_Tight({ subsets: ['latin'], variable: '--font-display', display: 'swap', weight: ['500', '600', '700'] });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap', weight: ['400', '500'] });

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
