"use client";

import { useId } from "react";

export interface Series {
  values: number[];
  color: string;
}

const W = 300;
const H = 100;

/** Responsive SVG area chart. No external dependency. */
export function AreaChart({ series, height = 120, max }: { series: Series[]; height?: number; max?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const len = Math.max(2, ...series.map((s) => s.values.length));
  const peak = max ?? Math.max(1, ...series.flatMap((s) => s.values));

  // مقادیر کمتر از طول کامل، از سمت راست چسبیده می‌شوند (نمودار زنده از راست پر می‌شود).
  const toPts = (vals: number[]) => {
    const off = len - vals.length;
    return vals.map((v, i) => {
      const x = ((i + off) / (len - 1)) * W;
      const y = H - (Math.min(v, peak) / peak) * (H - 6) - 3;
      return [x, y] as const;
    });
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-hidden>
      <defs>
        {series.map((s, i) => (
          <linearGradient key={i} id={`g${uid}${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={s.color} stopOpacity="0.32" />
            <stop offset="1" stopColor={s.color} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>
      {[0.25, 0.5, 0.75].map((y) => (
        <line key={y} x1="0" x2={W} y1={H * y} y2={H * y} stroke="rgba(148,163,184,0.1)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
      ))}
      {series.map((s, i) => {
        if (!s.values.length) return null;
        const pts = toPts(s.values);
        const line = "M" + pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" L");
        const first = pts[0][0];
        const last = pts[pts.length - 1][0];
        return (
          <g key={i}>
            <path d={`${line} L${last},${H} L${first},${H} Z`} fill={`url(#g${uid}${i})`} />
            <path d={line} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </svg>
  );
}

/** Circular gauge for percentages. */
export function Ring({ pct, size = 64, color = "#22d3ee" }: { pct: number; size?: number; color?: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="-rotate-90" aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="6" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - p / 100)}
        style={{ transition: "stroke-dashoffset 0.6s ease" }}
      />
    </svg>
  );
}
