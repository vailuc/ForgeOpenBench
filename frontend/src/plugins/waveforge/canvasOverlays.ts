import type uPlot from "uplot";
import type { TraceSnapshot, Cursor } from "./scopeTypes";
import { findFftPeaks } from "./fftEngine";

export const MAX_PHOSPHOR_TRACES = 8;

/* ── Trigger level line ─────────────────────────────────────────────── */
export interface TriggerLineDeps {
  getLevel: () => number;
  viewMode: string;
  getScale?: () => string;
}
export function makeDrawTriggerLine(deps: TriggerLineDeps): (u: uPlot) => void {
  return (u) => {
    if (deps.viewMode !== "time") return;
    const level = deps.getLevel();
    const ctx = u.ctx;
    const plotTop = u.bbox.top;
    const plotH = u.bbox.height;
    const plotLeft = u.bbox.left;
    const plotRight = plotLeft + u.bbox.width;
    // Use the plot's own scale so the line stays on its level after a zoom or pan.
    const y = u.valToPos(level, deps.getScale?.() ?? "y", true);
    if (!(y >= plotTop && y <= plotTop + plotH)) return;
    ctx.save();
    ctx.strokeStyle = "#FF00FF";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#FF00FF";
    ctx.font = "10px monospace";
    ctx.fillText(`${level.toFixed(2)}V`, plotRight - 45, y - 4);
    ctx.restore();
  };
}

// The FFT and XY plots have no scale of their own for CH2
const ch2ScaleOf = (u: uPlot) => (u.scales.y2 ? "y2" : "y");

/* ── Channel ground markers ─────────────────────────────────────────── */
export interface GroundMarkersDeps {
  getMarkers: () => { label: string; color: string; scale: string }[];
}

/** Where a 0 V tag goes: on its level, or at the edge of the plot that the level is beyond. */
export function groundMarkerPlacement(y: number, top: number, bottom: number, half: number): { y: number; off: "above" | "below" | null } {
  if (y < top + half) return { y: top + half, off: y < top ? "above" : null };
  if (y > bottom - half) return { y: bottom - half, off: y > bottom ? "below" : null };
  return { y, off: null };
}

/** A tag on the left edge at each channel's 0 V. Tags that would overlap go side by side. */
export function makeDrawGroundMarkers(deps: GroundMarkersDeps): (u: uPlot) => void {
  return (u) => {
    const ctx = u.ctx;
    const { left, top, height } = u.bbox;
    const pr = globalThis.devicePixelRatio || 1; // the canvas is in device pixels
    const width = 18 * pr, half = 7 * pr, point = 6 * pr;
    const placed: { x: number; y: number }[] = [];
    ctx.save();
    ctx.font = `bold ${Math.round(11 * pr)}px monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const marker of deps.getMarkers()) {
      const level = u.valToPos(0, marker.scale, true);
      if (!Number.isFinite(level)) continue;
      const { y, off } = groundMarkerPlacement(level, top, top + height, half);
      let x = left;
      while (placed.some(p => p.x === x && Math.abs(p.y - y) < 2 * half)) x += width + 2 * pr;
      placed.push({ x, y });
      const right = x + width;
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      if (off === null) {
        ctx.moveTo(x, y - half);
        ctx.lineTo(right - point, y - half);
        ctx.lineTo(right, y);
        ctx.lineTo(right - point, y + half);
        ctx.lineTo(x, y + half);
      } else {
        // Points out of the plot, towards the level
        const dir = off === "above" ? -1 : 1;
        ctx.moveTo(x, y - dir * half);
        ctx.lineTo(right, y - dir * half);
        ctx.lineTo(right, y + dir * half / 2);
        ctx.lineTo((x + right) / 2, y + dir * half);
        ctx.lineTo(x, y + dir * half / 2);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#111111";
      ctx.fillText(marker.label, (x + (off === null ? right - point : right)) / 2, y);
    }
    ctx.restore();
  };
}

/* ── Digital phosphor (fading trace echoes + rolling lock) ────────── */
export interface PhosphorDeps {
  tracesRef: { current: TraceSnapshot[] };
  enabledRef: { current: boolean };
  intensityRef: { current: number };
  maxTracesRef: { current: number };
  rollingTriggerTimesRef: { current: number[] };
  rollingLockedSnapRef: { current: TraceSnapshot | null };
}
export function makeDrawPhosphor(deps: PhosphorDeps): (u: uPlot) => void {
  return (u) => {
    const t0 = performance.now();
    const ctx = u.ctx;
    const traces = deps.tracesRef.current;
    const maxTraces = deps.maxTracesRef.current;
    const intensity = deps.intensityRef.current;
    if (deps.enabledRef.current && traces.length > 0) {
      const n = traces.length;
      for (let t = 0; t < n - 1; t++) {
        const snap = traces[t];
        const age = n - 1 - t;
        const opacity = Math.max(0, 1 - age / maxTraces) * intensity;
        if (opacity <= 0) continue;
        const len = snap.ys1.length;
        const drawStep = Math.max(1, Math.floor(len / 2000));
        let xFor: (i: number) => number | null;
        if (snap.mode === "time") {
          const xMin = u.scales.x.min ?? 0;
          const xMax = u.scales.x.max ?? 0;
          const triggerX = xMin + (xMax - xMin) * 0.25;
          const toff = snap.triggerOffset ?? 0;
          const sdt = snap.dt ?? 1e-6;
          xFor = (i: number) => u.valToPos(triggerX + (i - toff) * sdt, "x", true);
        } else {
          const xs = snap.xs;
          if (!xs) continue;
          xFor = (i: number) => u.valToPos(xs[i], "x", true);
        }
        ctx.beginPath();
        ctx.strokeStyle = `rgba(160,90,20,${opacity})`;
        ctx.lineWidth = 1;
        let first = true;
        for (let i = 0; i < len; i += drawStep) {
          const x = xFor(i);
          const y = u.valToPos(snap.ys1[i], "y", true);
          if (x == null || y == null) continue;
          if (first) { ctx.moveTo(x, y); first = false; }
          else { ctx.lineTo(x, y); }
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = `rgba(30,60,140,${opacity})`;
        ctx.lineWidth = 1;
        first = true;
        const ch2Scale = ch2ScaleOf(u);
        for (let i = 0; i < len; i += drawStep) {
          const x = xFor(i);
          const y = u.valToPos(snap.ys2[i], ch2Scale, true);
          if (x == null || y == null) continue;
          if (first) { ctx.moveTo(x, y); first = false; }
          else { ctx.lineTo(x, y); }
        }
        ctx.stroke();
      }
    }
    // Rolling-mode smart lock overlay
    const lockSnap = deps.rollingLockedSnapRef.current;
    const lockXs = lockSnap?.xs;
    if (lockSnap && lockSnap.mode === "time" && lockXs) {
      const lastTrigger = deps.rollingTriggerTimesRef.current[deps.rollingTriggerTimesRef.current.length - 1];
      const age = performance.now() - (lastTrigger ?? 0);
      if (age < 3000) {
        const xForLock = (i: number) => u.valToPos(lockXs[i], "x", true);
        ctx.beginPath();
        ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
        ctx.lineWidth = 1.5;
        let first = true;
        for (let i = 0; i < lockSnap.ys1.length; i++) {
          const x = xForLock(i);
          const y = u.valToPos(lockSnap.ys1[i], "y", true);
          if (x == null || y == null) continue;
          if (first) { ctx.moveTo(x, y); first = false; }
          else { ctx.lineTo(x, y); }
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = "rgba(96, 165, 250, 0.85)";
        ctx.lineWidth = 1.5;
        first = true;
        for (let i = 0; i < lockSnap.ys2.length; i++) {
          const x = xForLock(i);
          const y = u.valToPos(lockSnap.ys2[i], ch2ScaleOf(u), true);
          if (x == null || y == null) continue;
          if (first) { ctx.moveTo(x, y); first = false; }
          else { ctx.lineTo(x, y); }
        }
        ctx.stroke();
      }
    }
    const elapsed = performance.now() - t0;
    if (elapsed > 50) {
      // eslint-disable-next-line no-console
      console.log(`[DSO] drawPhosphor slow: ${elapsed.toFixed(1)}ms (${traces.length} traces)`);
    }
  };
}

/* ── Reference waveform ─────────────────────────────────────────────── */
export interface ReferenceDeps {
  snapRef: { current: TraceSnapshot | null };
}
export function makeDrawReference(deps: ReferenceDeps): (u: uPlot) => void {
  return (u) => {
    const snap = deps.snapRef.current;
    if (!snap || snap.mode !== "time" || !snap.xs) return;
    const ctx = u.ctx;
    const len = snap.ys1.length;
    if (len < 2) return;
    const drawStep = Math.max(1, Math.floor(len / 2000));
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.25)";
    ctx.lineWidth = 1;
    let first = true;
    for (let i = 0; i < len; i += drawStep) {
      const x = u.valToPos(snap.xs[i], "x", true);
      const y = u.valToPos(snap.ys1[i], "y", true);
      if (x == null || y == null) continue;
      if (first) { ctx.moveTo(x, y); first = false; }
      else { ctx.lineTo(x, y); }
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(96, 165, 250, 0.25)";
    ctx.lineWidth = 1;
    first = true;
    const ch2Scale = ch2ScaleOf(u);
    for (let i = 0; i < len; i += drawStep) {
      const x = u.valToPos(snap.xs[i], "x", true);
      const y = u.valToPos(snap.ys2[i], ch2Scale, true);
      if (x == null || y == null) continue;
      if (first) { ctx.moveTo(x, y); first = false; }
      else { ctx.lineTo(x, y); }
    }
    ctx.stroke();
    ctx.restore();
  };
}

/* ── Cursors ────────────────────────────────────────────────────────── */
export interface CursorDeps {
  cursorARef: { current: Cursor | null };
  cursorBRef: { current: Cursor | null };
}
function drawCursorMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.stroke();
}

export function makeDrawCursors(deps: CursorDeps): (u: uPlot) => void {
  return (u) => {
    const a = deps.cursorARef.current;
    const b = deps.cursorBRef.current;
    if (!a && !b) return;
    const ctx = u.ctx;
    const plotTop = u.bbox.top;
    const plotBottom = plotTop + u.bbox.height;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    if (a) {
      const x = u.valToPos(a.x, "x", true);
      const y = u.valToPos(a.y, "y", true);
      if (x != null) {
        ctx.strokeStyle = "#FFD700";
        ctx.beginPath();
        ctx.moveTo(x, plotTop);
        ctx.lineTo(x, plotBottom);
        ctx.stroke();
      }
      if (x != null && y != null) {
        drawCursorMarker(ctx, x, y, "#FFD700");
      }
    }
    if (b) {
      const x = u.valToPos(b.x, "x", true);
      const y = u.valToPos(b.y, "y", true);
      if (x != null) {
        ctx.strokeStyle = "#00FFFF";
        ctx.beginPath();
        ctx.moveTo(x, plotTop);
        ctx.lineTo(x, plotBottom);
        ctx.stroke();
      }
      if (x != null && y != null) {
        drawCursorMarker(ctx, x, y, "#00FFFF");
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  };
}

/* ── FFT peak markers ──────────────────────────────────────────────── */
export interface FftPeaksDeps {
  enabledRef: { current: boolean };
}
export function makeDrawFftPeaks(deps: FftPeaksDeps): (u: uPlot) => void {
  return (u) => {
    if (!deps.enabledRef.current) return;
    const freqs = u.data[0] as Float64Array | number[] | undefined;
    const mags = u.data[1] as Float64Array | number[] | undefined;
    if (!freqs || !mags || freqs.length === 0) return;
    const fArr = freqs instanceof Float64Array ? Array.from(freqs) : freqs;
    const mArr = mags instanceof Float64Array ? Array.from(mags) : mags;
    const peaks = findFftPeaks(fArr, mArr, 5, 0, 3);
    const ctx = u.ctx;
    ctx.save();
    ctx.fillStyle = "#F59E0B";
    ctx.font = "10px monospace";
    for (const p of peaks) {
      const x = u.valToPos(p.freq, "x", true);
      const y = u.valToPos(p.mag, "y", true);
      if (x == null || y == null) continue;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(`${p.freq >= 1e3 ? `${(p.freq / 1e3).toFixed(1)}kHz` : `${p.freq.toFixed(0)}Hz`}`, x + 5, y - 5);
    }
    ctx.restore();
  };
}

/* ── Overview zoom box ──────────────────────────────────────────────── */
export function makeDrawZoomBox(
  mainPlotRef: { current: uPlot | null }
): (u: uPlot) => void {
  return (u) => {
    const main = mainPlotRef.current;
    if (!main) return;
    const xMin = main.scales.x.min ?? 0;
    const xMax = main.scales.x.max ?? 0;
    const left = u.valToPos(xMin, "x", true);
    const right = u.valToPos(xMax, "x", true);
    if (left == null || right == null) return;
    const plotTop = u.bbox.top;
    const plotBottom = plotTop + u.bbox.height;
    const ctx = u.ctx;
    ctx.save();
    ctx.fillStyle = "rgba(245, 158, 11, 0.15)";
    ctx.fillRect(left, plotTop, right - left, plotBottom - plotTop);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.6)";
    ctx.lineWidth = 1;
    ctx.strokeRect(left, plotTop, right - left, plotBottom - plotTop);
    ctx.restore();
  };
}

// Joins XY points in the order they were sampled; uPlot's default path assumes X only increases.
export const xyPaths: uPlot.Series.PathBuilder = (plot, seriesIdx) => {
  const xs = plot.data[0];
  const ys = plot.data[seriesIdx];
  const stroke = new Path2D();
  for (let i = 0; i < xs.length; i++) {
    const x = plot.valToPos(xs[i], "x", true);
    const y = plot.valToPos(ys[i]!, "y", true);
    if (i === 0) stroke.moveTo(x, y);
    else stroke.lineTo(x, y);
  }
  return { stroke };
};
