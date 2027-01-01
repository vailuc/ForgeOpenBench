import { useCallback, useEffect, useRef, type RefObject } from "react";
import type uPlot from "uplot";

/**
 * Ring buffer of raw continuous-mode samples. The capture side pushes Bluetooth
 * chunks as they arrive; the playback loop reads them at a steady pace, which
 * hides the chunky arrival (a "jitter buffer").
 */
export class SampleRing {
  private readonly buf: Float64Array;
  /** Samples pushed since the last reset. */
  total = 0;
  /** Volts (or amps) per raw sample. */
  scale = 1;

  constructor(readonly capacity: number) {
    this.buf = new Float64Array(capacity);
  }

  push(samples: readonly number[], scale: number): void {
    this.scale = scale;
    for (const s of samples) this.buf[this.total++ % this.capacity] = s;
  }

  /** Scaled value of sample `index` (0 .. total-1; older ones are overwritten). */
  at(index: number): number {
    return this.buf[index % this.capacity] * this.scale;
  }

  reset(): void {
    this.total = 0;
    this.scale = 1;
  }
}

interface PlaybackOptions {
  plotRef: RefObject<uPlot | null>;
  ring: SampleRing;
  running: boolean;
  continuous: boolean;
  displayMode: "roll" | "sweep";
  windowMs: number;
  sampleRate: number;
  /** Samples per capture: the roll window length and the sweep length. */
  samplesPerSweep: number;
  /** One-shot "Draw" animation: reveal the capture over this long (0 = off). */
  crawlDurationMs: number;
  /** The one-shot capture being revealed. */
  values: readonly number[];
  /** Floating-input nulling control, mutated by the view's presence effect.
   *  When masked, the playback draws a flat line at mean instead of the ring's
   *  noise. Presentation-only — the ring itself is never altered. */
  nullCtl?: { masked: boolean; mean: number };
}

/** How far behind live the playback runs, so it rarely runs dry. */
const TARGET_LATENCY_MS = 300;
/** Completed sweeps kept for the phosphor afterglow. */
const PHOSPHOR_TRACES = 3;

/**
 * Animates the plot directly (bypassing React, so it can redraw 60 times a
 * second without re-rendering the page) while running:
 *  - continuous "roll": a window scrolling over the stream
 *  - continuous "sweep": a beam that wraps every capture, leaving a phosphor trail
 *  - one-shot with "Draw": the capture revealed progressively
 * Returns the draw hook that paints the phosphor trail.
 */
export function useRollPlayback(o: PlaybackOptions): { drawPhosphor: (u: uPlot) => void } {
  const { plotRef, ring, running, continuous, displayMode, crawlDurationMs } = o;
  // The animation loops read the latest options through this ref, so a change
  // (e.g. a new sample rate) does not have to restart them.
  const live = useRef(o);
  useEffect(() => { live.current = o; });

  const sweepHistory = useRef<{ trace: Float64Array; dt: number }[]>([]);

  // Continuous roll/sweep loop. A "read head" moves through the received
  // samples in real time; it speeds up when it falls behind and slows down
  // when the buffer runs low, so the trace moves smoothly although samples
  // arrive in bursts.
  useEffect(() => {
    if (!running || !continuous) return;
    let raf = 0;
    let readHead = 0;
    let lastFrame = 0;
    let lastSweep = 0;
    sweepHistory.current = [];

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const plot = plotRef.current;
      const total = ring.total;
      if (!plot || total === 0) return;
      const { sampleRate: sr, samplesPerSweep: cap, windowMs } = live.current;
      const dt = 1000 / sr;

      const frameMs = lastFrame ? now - lastFrame : 0;
      lastFrame = now;
      readHead = Math.max(0, Math.min(total - 1, readHead + (frameMs * sr / 1000) * playbackSpeed(total - readHead, sr)));
      const head = Math.floor(readHead);

      const ctl = live.current.nullCtl;
      const masked = ctl?.masked === true;
      const flat = ctl?.mean ?? 0;
      const yv = (idx: number) => (masked ? flat : ring.at(idx));

      if (displayMode === "roll") {
        const start = Math.max(0, head - cap);
        const n = head - start;
        if (n > 0) {
          plot.setData(series(n, (i) => (start + i) * dt, (i) => yv(start + i)), false);
          plot.setScale("x", { min: Math.max(0, head * dt - windowMs), max: head * dt });
        }
        return;
      }

      const sweep = Math.floor(head / cap);
      const start = sweep * cap;
      const n = Math.min(head - start, cap, total - start);
      if (n > 0) plot.setData(series(n, (i) => i * dt, (i) => yv(start + i)), false);
      plot.setScale("x", { min: 0, max: windowMs });
      if (sweep > lastSweep) {
        const prevStart = lastSweep * cap;
        const trace = Float64Array.from({ length: Math.min(cap, total - prevStart) }, (_, i) => yv(prevStart + i));
        sweepHistory.current = [{ trace, dt }, ...sweepHistory.current].slice(0, PHOSPHOR_TRACES);
        lastSweep = sweep;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      sweepHistory.current = [];
    };
  }, [running, continuous, displayMode, plotRef, ring]);

  // One-shot "Draw" animation: reveal the capture from left to right while it arrives.
  useEffect(() => {
    if (!running || continuous || crawlDurationMs === 0) return;
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const plot = plotRef.current;
      const progress = Math.min(1, (now - t0) / crawlDurationMs);
      if (plot) {
        const { values, samplesPerSweep, sampleRate, windowMs } = live.current;
        const n = Math.min(Math.floor(progress * samplesPerSweep), values.length);
        const dt = 1000 / sampleRate;
        if (n > 0) {
          plot.setData(series(n, (i) => i * dt, (i) => values[i]), false);
          plot.setScale("x", { min: 0, max: windowMs });
        }
      }
      if (progress < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running, continuous, crawlDurationMs, plotRef]);

  const drawPhosphor = useCallback((u: uPlot) => {
    const traces = sweepHistory.current;
    if (traces.length === 0) return;
    const ctx = u.ctx;
    ctx.save();
    ctx.strokeStyle = "#00e5a0";
    ctx.lineWidth = 1.5;
    traces.forEach(({ trace, dt }, age) => {
      ctx.globalAlpha = 0.35 / (age + 1);
      ctx.beginPath();
      for (let i = 0; i < trace.length; i++) {
        const x = u.valToPos(i * dt, "x", true);
        const y = u.valToPos(trace[i], "y", true);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.restore();
  }, []);

  return { drawPhosphor };
}

/** Speed up when the buffer runs far ahead of the read head, slow down when it runs dry. */
function playbackSpeed(aheadSamples: number, sampleRate: number): number {
  const target = (TARGET_LATENCY_MS * sampleRate) / 1000;
  if (aheadSamples > target * 3) return 1.8;
  if (aheadSamples > target * 1.5) return 1.15;
  if (aheadSamples < target * 0.3) return 0.3;
  if (aheadSamples < target * 0.7) return 0.7;
  return 1;
}

function series(n: number, x: (i: number) => number, y: (i: number) => number): uPlot.AlignedData {
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = x(i); ys[i] = y(i); }
  return [xs, ys] as unknown as uPlot.AlignedData;
}
