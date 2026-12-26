/**
 * The jitter inset — chef's popout design (PR40 rework, 2026-12-25).
 *
 * When NULL flattening is active the main trace shows the stabilized line,
 * and this inset shows what was removed: the raw capture, auto-scaled to its
 * own span, with the honest peak-to-peak figure in the caption. The instrument
 * can never hide — even a wrong presence verdict leaves the truth on screen.
 *
 * Deliberately dependency-light: an SVG polyline, no axes, no interaction.
 * The inset is a confession, not an instrument.
 */
import { useMemo } from "react";
import { formatSi } from "./types";

export function JitterInset({ xs, ys, unit, width = 168, height = 64 }: {
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  unit: string;
  width?: number;
  height?: number;
}) {
  const { points, span } = useMemo(() => {
    const n = Math.min(xs.length, ys.length);
    if (n < 2) return { points: "", span: 0 };
    let min = ys[0], max = ys[0];
    for (let i = 1; i < n; i++) {
      if (ys[i] < min) min = ys[i];
      if (ys[i] > max) max = ys[i];
    }
    const spanV = max - min;
    const x0 = xs[0], x1 = xs[n - 1];
    const xw = x1 - x0 || 1;
    const pad = 3;
    // y maps symmetric around the mean so a wandering baseline stays visible
    const mid = (max + min) / 2;
    const half = Math.max(spanV / 2, Number.EPSILON);
    let pts = "";
    const step = Math.max(1, Math.floor(n / width));
    for (let i = 0; i < n; i += step) {
      const px = pad + ((xs[i] - x0) / xw) * (width - 2 * pad);
      const py = height / 2 - ((ys[i] - mid) / half) * (height / 2 - pad);
      pts += `${px.toFixed(1)},${py.toFixed(1)} `;
    }
    return { points: pts.trim(), span: spanV };
  }, [xs, ys, width, height]);

  if (!points) return null;
  return (
    <div className="absolute bottom-2 left-2 z-10 rounded border border-fob-border/60 bg-fob-bg/85 px-1.5 py-1 shadow-md backdrop-blur-sm pointer-events-none">
      <svg width={width} height={height} className="block">
        <line x1={0} y1={height / 2} x2={width} y2={height / 2} stroke="currentColor" strokeOpacity={0.15} strokeWidth={1} />
        <polyline points={points} fill="none" stroke="#f0a35e" strokeWidth={1.2} strokeOpacity={0.95} />
      </svg>
      <div className="mt-0.5 text-center text-[9px] leading-tight text-fob-text-dim">
        raw input — {formatSi(span, unit)}pp
      </div>
    </div>
  );
}
