/**
 * Waveform frame-state analysis: per-sample state flaggers for the DSO evidence grid.
 *
 * The sampled trace is a stroboscopic sequence. This module does not decide
 * what the analog signal "really was"; it labels what each frame is doing —
 * holding high, holding low, rising, falling, unresolved, or quiet — and
 * exposes those labels as one-hot bitplanes. The grid is the evidence.
 */
export const FRAME_STATES = [
  "high-hold",
  "low-hold",
  "rising",
  "falling",
  "unresolved",
  "quiet",
] as const;

export type FrameState = typeof FRAME_STATES[number];

export interface FrameStatePlanes {
  highHold: Uint8Array;
  lowHold: Uint8Array;
  rising: Uint8Array;
  falling: Uint8Array;
  unresolved: Uint8Array;
  quiet: Uint8Array;
}

export interface FrameStateStats {
  highHoldFraction: number;
  lowHoldFraction: number;
  risingFraction: number;
  fallingFraction: number;
  unresolvedFraction: number;
  quietFraction: number;
  /** high-hold + low-hold; a hold requires local rail stability, not one isolated sample. */
  stableHoldFraction: number;
  transitionFraction: number;
  meanHoldRun: number;
  maxHoldRun: number;
  /** Median absolute sample-to-sample step as a fraction of the robust amplitude. */
  medianStepRatio: number;
  q90StepRatio: number;
  /** Fraction of adjacent steps that jump at least 45% of the robust amplitude. */
  bigJumpFraction: number;
  dominantState: FrameState;
}

export interface WaveformFrameAnalysis {
  states: FrameState[];
  confidence: number[];
  planes: FrameStatePlanes;
  base: number;
  top: number;
  amplitude: number;
  stats: FrameStateStats;
}

const HIGH_LEVEL = 0.78;
const LOW_LEVEL = 0.22;
const EDGE_STEP = 0.45;
const NEIGHBOR_TOLERANCE = 0.18;
const MID_SLOPE = 0.035;

function median(values: number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function quantile(values: number[], q: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

function quietAnalysis(n: number, base = NaN, top = NaN, amplitude = 0): WaveformFrameAnalysis {
  const states = Array<FrameState>(n).fill("quiet");
  const confidence = Array(n).fill(1);
  const planes = makePlanes(states);
  return {
    states,
    confidence,
    planes,
    base,
    top,
    amplitude,
    stats: {
      highHoldFraction: 0,
      lowHoldFraction: 0,
      risingFraction: 0,
      fallingFraction: 0,
      unresolvedFraction: 0,
      quietFraction: n ? 1 : 0,
      stableHoldFraction: 0,
      transitionFraction: 0,
      meanHoldRun: 0,
      maxHoldRun: 0,
      medianStepRatio: 0,
      q90StepRatio: 0,
      bigJumpFraction: 0,
      dominantState: "quiet",
    },
  };
}

const PLANE_KEY: Record<FrameState, keyof FrameStatePlanes> = {
  "high-hold": "highHold",
  "low-hold": "lowHold",
  rising: "rising",
  falling: "falling",
  unresolved: "unresolved",
  quiet: "quiet",
};

function makePlanes(states: FrameState[]): FrameStatePlanes {
  const planes: FrameStatePlanes = {
    highHold: new Uint8Array(states.length),
    lowHold: new Uint8Array(states.length),
    rising: new Uint8Array(states.length),
    falling: new Uint8Array(states.length),
    unresolved: new Uint8Array(states.length),
    quiet: new Uint8Array(states.length),
  };
  states.forEach((state, i) => { planes[PLANE_KEY[state]][i] = 1; });
  return planes;
}

export function analyzeFrameStates(samples: ArrayLike<number>): WaveformFrameAnalysis {
  const n = samples.length;
  if (n === 0) return quietAnalysis(0);

  let min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = samples[i];
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const midpoint = (min + max) / 2;
  const lower: number[] = [];
  const upper: number[] = [];
  for (let i = 0; i < n; i++) (samples[i] < midpoint ? lower : upper).push(samples[i]);
  const base = median(lower);
  const top = median(upper);
  const amplitude = top - base;
  if (!(amplitude > 0) || !Number.isFinite(amplitude)) return quietAnalysis(n, base, top, amplitude);

  const normalized = new Array<number>(n);
  for (let i = 0; i < n; i++) normalized[i] = (samples[i] - base) / amplitude;

  const states = Array<FrameState>(n).fill("unresolved");
  const confidence = Array<number>(n).fill(0);
  const high = normalized.map((x) => x >= HIGH_LEVEL);
  const low = normalized.map((x) => x <= LOW_LEVEL);
  const diffs = new Array<number>(Math.max(0, n - 1));
  for (let i = 0; i < n - 1; i++) diffs[i] = normalized[i + 1] - normalized[i];

  // A rail-to-rail jump is transition evidence even when it completes between
  // two samples. The mark lands on the first post-edge frame.
  for (let i = 0; i < diffs.length; i++) {
    const d = diffs[i];
    if (d >= EDGE_STEP) {
      states[i + 1] = "rising";
      confidence[i + 1] = Math.min(1, Math.abs(d));
    } else if (d <= -EDGE_STEP) {
      states[i + 1] = "falling";
      confidence[i + 1] = Math.min(1, Math.abs(d));
    }
  }

  // A hold is temporal structure: the frame must share its rail with at least
  // one nearby neighbor through a small step. Isolated rail samples in a
  // rail-switching sequence are not holds.
  for (let i = 0; i < n; i++) {
    if (states[i] === "rising" || states[i] === "falling") continue;
    for (const [state, onRail, railLevel] of [
      ["high-hold", high, 1],
      ["low-hold", low, 0],
    ] as const) {
      if (!onRail[i]) continue;
      const prevOk = i > 0 && onRail[i - 1] && Math.abs(normalized[i] - normalized[i - 1]) < NEIGHBOR_TOLERANCE;
      const nextOk = i < n - 1 && onRail[i + 1] && Math.abs(normalized[i + 1] - normalized[i]) < NEIGHBOR_TOLERANCE;
      if (prevOk || nextOk) {
        states[i] = state;
        confidence[i] = Math.max(0, Math.min(1, 1 - Math.abs(normalized[i] - railLevel)));
      }
      break;
    }
  }

  // Mid-band frames are migrations. Their direction comes from local slope;
  // a flat frame in the middle is unresolved rather than a false hold.
  for (let i = 0; i < n; i++) {
    if (states[i] !== "unresolved") continue;
    const before = i > 0 ? normalized[i - 1] : normalized[i];
    const after = i < n - 1 ? normalized[i + 1] : normalized[i];
    const slope = (after - before) / (i > 0 && i < n - 1 ? 2 : 1);
    if (normalized[i] > LOW_LEVEL && normalized[i] < HIGH_LEVEL) {
      if (slope > MID_SLOPE) {
        states[i] = "rising";
        confidence[i] = Math.min(1, Math.abs(slope) * 5);
      } else if (slope < -MID_SLOPE) {
        states[i] = "falling";
        confidence[i] = Math.min(1, Math.abs(slope) * 5);
      }
    }
  }

  const planes = makePlanes(states);
  const counts = Object.fromEntries(FRAME_STATES.map((state) => [state, 0])) as Record<FrameState, number>;
  for (const state of states) counts[state]++;

  const holdRuns: number[] = [];
  let runState: FrameState | null = null;
  let runLength = 0;
  for (const state of states) {
    const holding = state === "high-hold" || state === "low-hold";
    if (holding) {
      if (state === runState) runLength++;
      else {
        if (runState) holdRuns.push(runLength);
        runState = state;
        runLength = 1;
      }
    } else {
      if (runState) holdRuns.push(runLength);
      runState = null;
      runLength = 0;
    }
  }
  if (runState) holdRuns.push(runLength);

  const absDiffs = diffs.map((x) => Math.abs(x));
  const fraction = (state: FrameState) => counts[state] / n;
  const stats: FrameStateStats = {
    highHoldFraction: fraction("high-hold"),
    lowHoldFraction: fraction("low-hold"),
    risingFraction: fraction("rising"),
    fallingFraction: fraction("falling"),
    unresolvedFraction: fraction("unresolved"),
    quietFraction: fraction("quiet"),
    stableHoldFraction: (counts["high-hold"] + counts["low-hold"]) / n,
    transitionFraction: (counts.rising + counts.falling) / n,
    meanHoldRun: holdRuns.length ? holdRuns.reduce((a, b) => a + b, 0) / holdRuns.length : 0,
    maxHoldRun: holdRuns.length ? Math.max(...holdRuns) : 0,
    medianStepRatio: absDiffs.length ? median(absDiffs) : 0,
    q90StepRatio: absDiffs.length ? quantile(absDiffs, 0.9) : 0,
    bigJumpFraction: absDiffs.length ? absDiffs.filter((x) => x >= EDGE_STEP).length / absDiffs.length : 0,
    dominantState: FRAME_STATES.reduce((best, state) => counts[state] > counts[best] ? state : best, "quiet" as FrameState),
  };

  return { states, confidence, planes, base, top, amplitude, stats };
}

/**
 * Row-wise OR compression for the evidence raster. A compressed time column
 * may contain several sequential states; each flagger row keeps its own bit
 * instead of competing in a winner-take-all majority vote. This preserves
 * sparse edges as visible transitions while the exact per-sample states remain
 * available underneath.
 */
export function compressFrameStatePlanes(states: readonly FrameState[], width: number): FrameStatePlanes {
  const planes: FrameStatePlanes = {
    highHold: new Uint8Array(Math.max(0, width)),
    lowHold: new Uint8Array(Math.max(0, width)),
    rising: new Uint8Array(Math.max(0, width)),
    falling: new Uint8Array(Math.max(0, width)),
    unresolved: new Uint8Array(Math.max(0, width)),
    quiet: new Uint8Array(Math.max(0, width)),
  };
  const n = states.length;
  if (n === 0 || width <= 0) return planes;
  for (let column = 0; column < width; column++) {
    const start = Math.floor((column * n) / width);
    let end = Math.floor(((column + 1) * n) / width);
    if (end <= start) end = Math.min(n, start + 1);
    for (let i = start; i < end; i++) planes[PLANE_KEY[states[i]]][column] = 1;
  }
  return planes;
}
