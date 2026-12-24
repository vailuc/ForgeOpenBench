import { useMemo } from "react";
import { analyzePulses, valueAtX, type PulseMetrics } from "./pulseMetrics";
import { computeMetrics, type WaveformMetrics } from "./waveformMetrics";

export interface CursorReadout {
  /** Cursor positions on the x axis (ms). */
  a: number;
  b: number;
  /** Trace values at the cursors (NaN outside the trace). */
  va: number;
  vb: number;
}

export interface ScopeMeasurements {
  basic: WaveformMetrics;
  pulse: PulseMetrics;
  /** True when the measurements cover only the span between the cursors. */
  gated: boolean;
  cursors: CursorReadout | null;
}

/**
 * Measurements for one capture (`ys` sampled at `sampleRate`, positioned on
 * `xs` in ms). With `cursors`, amplitude/pulse metrics cover only A–B and the
 * trace values at both cursors are returned.
 */
export function useScopeMeasurements(
  xs: readonly number[],
  ys: readonly number[],
  sampleRate: number,
  cursors: readonly [number, number] | null,
): ScopeMeasurements {
  const hasCursors = cursors !== null;
  const [a, b] = cursors ?? [NaN, NaN];
  return useMemo(() => {
    let span = ys as number[];
    const gated = hasCursors && xs.length === ys.length;
    if (gated) {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      span = span.filter((_, i) => xs[i] >= lo && xs[i] <= hi);
    }
    return {
      basic: computeMetrics(span, sampleRate),
      pulse: analyzePulses(span, sampleRate),
      gated,
      cursors: !hasCursors ? null : {
        a, b, va: valueAtX(xs as number[], ys as number[], a), vb: valueAtX(xs as number[], ys as number[], b),
      },
    };
  }, [xs, ys, sampleRate, hasCursors, a, b]);
}
