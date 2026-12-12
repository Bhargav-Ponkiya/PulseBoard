'use client';

import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MonitorView } from '@/lib/types';

/** Latency over the last 24 h; failed checks are drawn at the baseline in red. */
export function LatencyChart({ series }: { series: MonitorView['stats']['series'] }) {
  const data = series.map((p) => ({ t: new Date(p.t).getTime(), latency: p.status === 'UP' ? p.latencyMs : null, down: p.status === 'DOWN' ? 0 : null }));
  return (
    <div className="h-20 w-full" role="img" aria-label="Response time over the last 24 hours">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="lat" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(200 241 105)" stopOpacity={0.25} />
              <stop offset="100%" stopColor="rgb(200 241 105)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} hide />
          <YAxis hide domain={[0, 'auto']} />
          <Tooltip
            cursor={{ stroke: 'rgb(52 52 60)' }}
            contentStyle={{ background: 'rgb(24 24 28)', border: '1px solid rgb(52 52 60)', borderRadius: 8, fontSize: 12 }}
            labelFormatter={(t) => new Date(Number(t)).toLocaleTimeString()}
            formatter={(value, name) => (name === 'down' ? ['failed', 'check'] : [`${String(value)} ms`, 'latency'])}
          />
          <Area type="monotone" dataKey="latency" stroke="rgb(200 241 105)" strokeWidth={1.5} fill="url(#lat)" connectNulls isAnimationActive={false} />
          <Area type="step" dataKey="down" stroke="rgb(248 113 113)" strokeWidth={3} fill="none" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
