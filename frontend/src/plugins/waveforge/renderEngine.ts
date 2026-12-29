import type uPlot from "uplot";
import type { TraceSnapshot, MathState, HorizontalState, TriggerState, VerticalState } from "./scopeTypes";
import { fftMagnitude } from "./fftEngine";
import { MAX_PHOSPHOR_TRACES } from "./canvasOverlays";
import { triggerSamples } from "./coupling";
import { DEFAULT_AVG_S, movingAverage } from "./movingAverage";

export interface RenderCtx {
  plotRef: { current: uPlot | null };
  overviewPlotRef: { current: uPlot | null };
  viewMode: "time" | "fft" | "xy";
  sampleRateRef: { current: number };
  mathRef: { current: MathState };
  phosphorEnabledRef: { current: boolean };
  horizontalRef: { current: HorizontalState };
  triggerRef: { current: TriggerState };
  ch1VerticalRef: { current: VerticalState };
  ch2VerticalRef: { current: VerticalState };
  windowMs: number;
  triggerDc?: number; // DC level in the trigger source's samples, for AC trigger coupling
  // Mutable output refs
  phosphorTracesRef: { current: TraceSnapshot[] };
  plotThrottleRef: { current: number };
  forceTriggerRef: { current: ((c1: number[], c2: number[]) => void) | null };
  chunkTimesRef: { current: number[] };
  renderCountRef: { current: number };
  renderRateT0Ref: { current: number };
}

// Most recent trigger with a complete window around it: 25% of the samples before, 75% after.
export function findTriggerIndex(buf: number[], trigger: TriggerState, sampleRate: number, searchWindowSamples?: number): number {
  if (buf.length < 100) return -1;
  const level = trigger.level;
  const slope = trigger.slope;
  const sr = sampleRate || 4_000_000;
  const defaultWindow = Math.max(500, Math.ceil(sr * 0.001));
  const windowSamples = searchWindowSamples ? Math.max(100, searchWindowSamples) : defaultWindow;
  const preTrigger = Math.floor(windowSamples * 0.25);
  const newest = buf.length - (windowSamples - preTrigger);
  const oldest = Math.max(1, preTrigger, buf.length - windowSamples * 2);
  for (let i = newest; i >= oldest; i--) {
    const prev = buf[i - 1], curr = buf[i];
    if (slope === "rise" && prev <= level && curr > level) return i;
    if (slope === "fall" && prev >= level && curr < level) return i;
    if (slope === "both" && ((prev <= level && curr > level) || (prev >= level && curr < level))) return i;
  }
  return -1;
}

// Range of the data plus 5% on each side. uPlot's own X range takes the first and last
// samples as the limits, which is wrong when X is a signal.
function paddedRange(data: Float64Array): { min: number; max: number } {
  let min = data[0], max = data[0];
  for (const v of data) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const pad = Math.max((max - min) * 0.05, 0.001);
  return { min: min - pad, max: max + pad };
}

// Time the main plot shows while capturing: long windows are cut so that the trace reacts quickly.
// Roll mode gets an even smaller window so it feels like a streaming scope.
export function liveWindowMs(windowMs: number, rollMode: boolean): number {
  return Math.min(windowMs, rollMode ? 50 : 200);
}

export function renderNow(
  ctx: RenderCtx,
  ch1: number[],
  ch2: number[],
  nowPerf: number,
  opts?: { phosphorOnly?: boolean }
): void {
  const force = () => renderNow(ctx, ch1, ch2, nowPerf);
  ctx.forceTriggerRef.current = force;
  ctx.plotThrottleRef.current = nowPerf;
  const plot = ctx.plotRef.current;
  if (!plot) return;
  const renderT0 = performance.now();
  const lastChunkT = ctx.chunkTimesRef.current.length > 0 ? ctx.chunkTimesRef.current[ctx.chunkTimesRef.current.length - 1] : renderT0;
  const e2eLatency = renderT0 - lastChunkT;
  const n = ch1.length;
  const width = plot.width ?? 1000;
  const target = Math.max(1000, width * 2);
  const vm = ctx.viewMode;

  if (vm !== "time") {
    // FFT and XY work on the latest window; the buffer holds more
    const windowSamples = Math.max(100, Math.ceil(ctx.windowMs / 1000 * (ctx.sampleRateRef.current || 4_000_000)));
    ch1 = ch1.slice(-windowSamples);
    ch2 = ch2.slice(-windowSamples);
  }

  if (vm === "fft") {
    const src = ctx.mathRef.current.sourceA === "ch2" ? ch2 : ch1;
    if (src.length < 16) return;
    const { freqs, mags } = fftMagnitude(src, ctx.sampleRateRef.current);
    const fn = freqs.length;
    const fArr = new Float64Array(fn);
    const mArr = new Float64Array(fn);
    for (let i = 0; i < fn; i++) { fArr[i] = freqs[i]; mArr[i] = mags[i]; }
    plot.setData([fArr, mArr, new Float64Array(fn), new Float64Array(fn)]);
    return;
  }

  if (vm === "xy") {
    const a = ctx.mathRef.current.sourceA === "ch2" ? ch2 : ch1;
    const b = ctx.mathRef.current.sourceB === "ch2" ? ch2 : ch1;
    const len = Math.min(a.length, b.length);
    if (len < 2) return;
    const xs = new Float64Array(len);
    const ys = new Float64Array(len);
    for (let i = 0; i < len; i++) { xs[i] = a[i]; ys[i] = b[i]; }
    plot.batch(() => {
      plot.setData([xs, ys, new Float64Array(len), new Float64Array(len)]);
      plot.setScale("x", paddedRange(xs));
      plot.setScale("y", paddedRange(ys));
    });
    if (ctx.phosphorEnabledRef.current) {
      const snap: TraceSnapshot = {
        mode: "xy",
        xs: new Float64Array(a.slice(0, len)),
        ys1: new Float64Array(b.slice(0, len)),
        ys2: new Float64Array(len),
      };
      ctx.phosphorTracesRef.current.push(snap);
      if (ctx.phosphorTracesRef.current.length > MAX_PHOSPHOR_TRACES) {
        ctx.phosphorTracesRef.current.shift();
      }
    }
    return;
  }

  // time mode
  const dt = 1 / (ctx.sampleRateRef.current || 4_000_000);
  const isPeak = ctx.horizontalRef.current.acquireMode === "peak";
  const math = ctx.mathRef.current;
  // Averaged before peak detect, which keeps only the extremes of each bin
  let avg = math.enabled && math.op === "avg"
    ? movingAverage(math.sourceA === "ch2" ? ch2 : ch1, (math.avgS ?? DEFAULT_AVG_S) / dt) : null;
  let r1 = ch1, r2 = ch2;
  if (isPeak && n > target) {
    // The buffer holds more than one window; show the latest one
    const first = Math.max(0, n - Math.ceil(ctx.windowMs / 1000 / dt));
    const step = Math.max(1, Math.floor((n - first) / target));
    const full = avg;
    r1 = []; r2 = [];
    if (full) avg = [];
    for (let i = first; i < n; i += step) {
      const end = Math.min(i + step, n);
      let min1 = ch1[i], max1 = ch1[i];
      let min2 = ch2[i], max2 = ch2[i];
      for (let j = i + 1; j < end; j++) {
        if (ch1[j] < min1) min1 = ch1[j]; if (ch1[j] > max1) max1 = ch1[j];
        if (ch2[j] < min2) min2 = ch2[j]; if (ch2[j] > max2) max2 = ch2[j];
      }
      r1.push(min1, max1); r2.push(min2, max2);
      if (full && avg) avg.push(full[i], full[end - 1]);
    }
  }
  const rn = r1.length;

  const doMath = ctx.mathRef.current.enabled && ctx.mathRef.current.op !== "fft" && ctx.mathRef.current.op !== "xy";
  const mathArr = avg ?? new Array(rn).fill(0);
  if (doMath && !avg) {
    const a = ctx.mathRef.current.sourceA === "ch2" ? r2 : r1;
    const b = ctx.mathRef.current.sourceB === "ch2" ? r2 : r1;
    for (let i = 0; i < rn; i++) {
      const av = a[i] ?? 0, bv = b[i] ?? 0;
      const op = ctx.mathRef.current.op;
      if (op === "add") mathArr[i] = av + bv;
      else if (op === "sub") mathArr[i] = av - bv;
      else if (op === "mul") mathArr[i] = av * bv;
      else if (op === "div") mathArr[i] = bv !== 0 ? av / bv : 0;
    }
  }

  const onCh2 = ctx.triggerRef.current.source === "ch2";
  // Peak detect leaves fewer samples per second than were captured
  const tRate = (ctx.sampleRateRef.current || 4_000_000) * (n > 0 ? rn / n : 1);
  const tSrc = triggerSamples(onCh2 ? r2 : r1, ctx.triggerRef.current.coupling, tRate, ctx.triggerDc ?? 0,
    (onCh2 ? ctx.ch2VerticalRef : ctx.ch1VerticalRef).current.vDiv);
  const sr = ctx.sampleRateRef.current || 4_000_000;
  const fullWindowSamples = Math.max(100, Math.ceil(ctx.windowMs / 1000 * sr));
  const rollMode = ctx.horizontalRef.current.rollMode;
  const liveMs = liveWindowMs(ctx.windowMs, rollMode);
  const liveWindowSamples = Math.max(100, Math.ceil(liveMs / 1000 * sr));
  if (liveWindowSamples < fullWindowSamples && Math.random() < 0.02) {
    console.log(`[DSO] live window: ${liveMs}ms / ${liveWindowSamples} samples, full: ${ctx.windowMs}ms / ${fullWindowSamples} samples, roll=${rollMode}`);
  }
  const tIdx = rollMode ? -1 : findTriggerIndex(tSrc, ctx.triggerRef.current, ctx.sampleRateRef.current, liveWindowSamples);
  const alignTrigger = !rollMode && tIdx >= 0 && rn >= liveWindowSamples;
  let triggerTime = -1;
  let s1 = r1, s2 = r2, sM = mathArr;
  let startIdx = 0;
  if (alignTrigger) {
    const preTrigger = Math.floor(liveWindowSamples * 0.25);
    const postTrigger = liveWindowSamples - preTrigger;
    startIdx = Math.max(0, tIdx - preTrigger);
    const endIdx = Math.min(rn, tIdx + postTrigger);
    s1 = r1.slice(startIdx, endIdx);
    s2 = r2.slice(startIdx, endIdx);
    sM = mathArr.slice(startIdx, endIdx);
    // Interpolate between the samples on both sides of the crossing
    const prev = tSrc[tIdx - 1], curr = tSrc[tIdx];
    triggerTime = (tIdx - 1 + (ctx.triggerRef.current.level - prev) / (curr - prev)) * dt;
  } else if (rn > liveWindowSamples) {
    // No trigger found: show the latest live data instead of the oldest full-window data
    startIdx = rn - liveWindowSamples;
    s1 = r1.slice(startIdx);
    s2 = r2.slice(startIdx);
    sM = mathArr.slice(startIdx);
  }
  // Keep the full-window start index for the overview plot
  const fullStartIdx = Math.max(0, rn > fullWindowSamples ? rn - fullWindowSamples : 0);
  const sn = s1.length;

  // Phosphor capture
  if (ctx.phosphorEnabledRef.current && sn > 0) {
    const snap: TraceSnapshot = {
      mode: "time",
      ys1: new Float64Array(s1),
      ys2: new Float64Array(s2),
      triggerOffset: alignTrigger ? (triggerTime / dt - startIdx) : Math.floor(sn * 0.25),
      dt,
    };
    ctx.phosphorTracesRef.current.push(snap);
    if (ctx.phosphorTracesRef.current.length > MAX_PHOSPHOR_TRACES) {
      ctx.phosphorTracesRef.current.shift();
    }
  }

  if (opts?.phosphorOnly) {
    plot.redraw(false, false);
    return;
  }

  // Render aligned or full
  const doDecimate = sn > target && !isPeak;
  const step = doDecimate ? Math.floor(sn / target) : 1;
  const m = doDecimate ? Math.ceil(sn / step) : sn;
  let xs: Float64Array, ys1Arr: Float64Array, ys2Arr: Float64Array, ysMArr: Float64Array;
  if (!doDecimate) {
    xs = Float64Array.from({ length: sn }, (_, i) => (startIdx + i) * dt);
    ys1Arr = new Float64Array(s1); ys2Arr = new Float64Array(s2); ysMArr = new Float64Array(sM);
    plot.setData([xs, ys1Arr, ys2Arr, ysMArr]);
  } else {
    xs = new Float64Array(m); ys1Arr = new Float64Array(m); ys2Arr = new Float64Array(m); ysMArr = new Float64Array(m);
    for (let i = 0, j = 0; i < sn; i += step, j++) {
      xs[j] = (startIdx + i) * dt; ys1Arr[j] = s1[i]; ys2Arr[j] = s2[i]; ysMArr[j] = sM[i];
    }
    plot.setData([xs, ys1Arr, ys2Arr, ysMArr]);
  }
  // Overview: always show the full capture window, not just the live slice
  const ov = ctx.overviewPlotRef.current;
  if (ov) {
    const ovLen = rn - fullStartIdx;
    const xsOv = Float64Array.from({ length: ovLen }, (_, i) => (fullStartIdx + i) * dt);
    ov.setData([xsOv, new Float64Array(r1.slice(fullStartIdx)), new Float64Array(r2.slice(fullStartIdx)), new Float64Array(mathArr.slice(fullStartIdx))]);
  }
  // Force scale during acquisition
  const posOffset = (ctx.triggerRef.current.source === "ch2"
    ? ctx.ch2VerticalRef.current.position * ctx.ch2VerticalRef.current.vDiv
    : ctx.ch1VerticalRef.current.position * ctx.ch1VerticalRef.current.vDiv);
  const yRange = ctx.ch1VerticalRef.current.vDiv * 10;
  const yMin = -yRange / 2 + posOffset;
  const yMax = yRange / 2 + posOffset;
  let dataMin: number;
  let dataMax: number;
  if (alignTrigger && triggerTime >= 0) {
    const windowSize = liveWindowSamples * dt;
    dataMin = triggerTime - windowSize * 0.25;
    dataMax = triggerTime + windowSize * 0.75;
  } else {
    dataMin = sn > 0 ? startIdx * dt : 0;
    dataMax = sn > 0 ? (startIdx + (m - 1) * step) * dt : 0;
  }
  const range = dataMax - dataMin;
  const delay = (ctx.horizontalRef.current.position / 100) * range;
  plot.setScale('x', { min: dataMin + delay, max: dataMax + delay });
  plot.setScale('y', { min: yMin, max: yMax });

  // Render-rate diagnostics
  ctx.renderCountRef.current++;
  const rrNow = performance.now();
  if (ctx.renderRateT0Ref.current === 0) ctx.renderRateT0Ref.current = rrNow;
  if (rrNow - ctx.renderRateT0Ref.current >= 1000) {
    console.log(`[DSO] render rate: ${ctx.renderCountRef.current}/s`);
    ctx.renderCountRef.current = 0;
    ctx.renderRateT0Ref.current = rrNow;
  }

  const renderElapsed = performance.now() - renderT0;
  if (renderElapsed > 100) {
    console.log(`[DSO] renderNow slow: ${renderElapsed.toFixed(1)}ms (sn=${sn}, doDecimate=${doDecimate})`);
  }
  if (e2eLatency > 200) {
    console.log(`[DSO] e2e latency: ${e2eLatency.toFixed(1)}ms (render=${renderElapsed.toFixed(1)}ms)`);
  }
}
