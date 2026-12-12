import { ImageResponse } from 'next/og';

export const alt = 'PulseBoard: from error spike to root cause';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const runtime = 'edge';

/** Social preview image, rendered at build time. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '72px',
          background: '#0a0a0c',
          backgroundImage: 'radial-gradient(60% 60% at 80% 0%, rgba(200,241,105,0.14), transparent 70%)',
          color: '#ededf0',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <svg width="64" height="64" viewBox="0 0 32 32">
            <rect x="1" y="1" width="30" height="30" rx="8" fill="#18181c" stroke="#34343c" />
            <path d="M5 17h5l2.5-6 4 12 3-9 2 3H27" fill="none" stroke="#c8f169" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span style={{ fontSize: 40, fontWeight: 600 }}>PulseBoard</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <span style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>From error spike to root cause.</span>
          <span style={{ fontSize: 30, color: '#a8a8b2', lineHeight: 1.4 }}>
            One incident instead of fifty alerts, linked to the suspect commit and similar past errors, with an evidence-cited AI report.
          </span>
        </div>
        <span style={{ fontSize: 24, color: '#c8f169', fontFamily: 'monospace' }}>Open-source incident correlation</span>
      </div>
    ),
    size,
  );
}
