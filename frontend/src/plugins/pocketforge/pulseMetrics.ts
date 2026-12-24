/**
 * Edge and pulse measurements for a single DSO capture.
 *
 * Levels are taken from the signal itself: base/top are the medians of the
 * samples below/above the min-max midpoint, so a few overshoot or noise
 * samples do not move them. Edges are detected on the 50 % level with 10 %
 * hysteresis and their times are linearly interpolated between samples, so a
 * single pulse can be measured as well as a pulse train.
 *
 * All times are in seconds; sample positions are fractional sample indices.
 */

export interface PulseMetrics {
  /** True when the capture looks like a two-level signal with real edges. */
  hasEdges: boolean;
  base: number;
  top: number;
  amplitude: number;
  /** Fractional sample indices of 50 % crossings. */
  rising: number[];
  falling: number[];
  /** Mean high time (rising -> next falling); NaN when no complete pulse. */
  positiveWidth: number;
  /** Mean low time (falling -> next rising); NaN when none. */
  negativeWidth: number;
  /** Mean rising-to-rising (or falling-to-falling) time; NaN with < 2 like edges. */
  period: number;
  frequency: number;
  /** positiveWidth / period, 0..1; NaN when either is unknown. */
  duty: number;
  /** Mean 10-90 % rise time; NaN when unknown. */
  riseTime: number;
  fallTime: number;
  /** True when the edge is faster than one sample period (value is an upper bound). */
  riseAtLimit: boolean;
  fallAtLimit: boolean;
}

const NONE: PulseMetrics = {
  hasEdges: false, base: NaN, top: NaN, amplitude: NaN, rising: [], falling: [],
  positiveWidth: NaN, negativeWidth: NaN, period: NaN, frequency: NaN, duty: NaN,
  riseTime: NaN, fallTime: NaN, riseAtLimit: false, fallAtLimit: false,
};

function median(a: number[]): number {
  if (a.length === 0) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function mean(a: number[]): number {
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
}

/** Fractional index in [i, i+1] where the segment crosses `level`. */
function cross(v: number[], i: number, level: number): number {
  const d = v[i + 1] - v[i];
  return d === 0 ? i : i + (level - v[i]) / d;
}

export function analyzePulses(v: number[], sampleRate: number): PulseMetrics {
  const n = v.length;
  if (n < 4 || !(sampleRate > 0)) return NONE;

  let min = Infinity, max = -Infinity;
  for (const x of v) { if (x < min) min = x; if (x > max) max = x; }
  const mid0 = (min + max) / 2;
  const base = median(v.filter((x) => x < mid0));
  const top = median(v.filter((x) => x >= mid0));
  const amplitude = top - base;
  if (!(amplitude > 0)) return NONE;

  // Noise estimate from sample-to-sample differences (robust to the edges).
  // A signal whose two levels are not clearly above the noise is not a pulse
  // signal: report levels only, no edges.
  const diffs: number[] = [];
  for (let i = 1; i < n; i++) diffs.push(Math.abs(v[i] - v[i - 1]));
  const sigma = (median(diffs) * 1.4826) / Math.SQRT2;
  if (amplitude < 8 * sigma) return { ...NONE, base, top, amplitude };

  const mid = (base + top) / 2;
  const hyst = 0.1 * amplitude;
  const hi = mid + hyst, lo = mid - hyst;

  // Walk through the samples remembering whether the signal is high or low.
  // It only counts as switching once it passes mid ± hysteresis, so noise
  // around the middle does not create false edges. The edge time is where
  // the signal crossed the middle level, interpolated between two samples.
  const rising: number[] = [];
  const falling: number[] = [];
  let high = v[0] > mid;
  for (let i = 1; i < n; i++) {
    if (!high && v[i] > hi) {
      let j = i - 1;
      while (j > 0 && v[j] > mid) j--;
      rising.push(cross(v, j, mid));
      high = true;
    } else if (high && v[i] < lo) {
      let j = i - 1;
      while (j > 0 && v[j] < mid) j--;
      falling.push(cross(v, j, mid));
      high = false;
    }
  }
  if (rising.length === 0 && falling.length === 0) return { ...NONE, base, top, amplitude };

  const dt = 1 / sampleRate;
  const l10 = base + 0.1 * amplitude, l90 = base + 0.9 * amplitude;

  // 10-90 % transition time around each edge: search back from the edge for
  // the last sample below 10 % (above 90 % for falling) and forward for the
  // first sample past 90 %, then interpolate both crossings. The search never
  // goes past the neighbouring edges.
  const edgeTimes = (edges: number[], others: number[], up: boolean) => {
    const out: number[] = [];
    let atLimit = false;
    for (const e of edges) {
      const prev = Math.max(0, Math.ceil(Math.max(-1, ...others.filter((o) => o < e))));
      const nextO = others.find((o) => o > e);
      const next = Math.min(n - 1, nextO === undefined ? n - 1 : Math.floor(nextO));
      const start = up ? l10 : l90, end = up ? l90 : l10;
      const before = (x: number) => (up ? x <= start : x >= start);
      const after = (x: number) => (up ? x >= end : x <= end);
      let a = Math.floor(e);
      while (a > prev && !before(v[a])) a--;
      if (!before(v[a])) continue;
      let b = Math.ceil(e);
      while (b < next && !after(v[b])) b++;
      if (!after(v[b])) continue;
      // interpolate the exact crossings inside [a, b]
      let ta = a;
      for (let k = a; k < b; k++) if (before(v[k]) && !before(v[k + 1])) { ta = cross(v, k, start); break; }
      let tb = b;
      for (let k = b; k > a; k--) if (after(v[k]) && !after(v[k - 1])) { tb = cross(v, k - 1, end); break; }
      const t = Math.max(0, tb - ta);
      if (b - a <= 1) atLimit = true;
      out.push(t * dt);
    }
    return { t: mean(out), atLimit: atLimit && out.length > 0 };
  };
  const rise = edgeTimes(rising, falling, true);
  const fall = edgeTimes(falling, rising, false);

  // Pulse widths: from each edge to the next edge of the other kind
  // (rising → falling = high time, falling → rising = low time), averaged.
  const widths = (from: number[], to: number[]) => {
    const w: number[] = [];
    for (const f of from) {
      const t = to.find((x) => x > f);
      if (t !== undefined) w.push((t - f) * dt);
    }
    return mean(w);
  };
  const positiveWidth = widths(rising, falling);
  const negativeWidth = widths(falling, rising);

  const spacing = (e: number[]) => (e.length >= 2 ? ((e[e.length - 1] - e[0]) / (e.length - 1)) * dt : NaN);
  const period = rising.length >= 2 ? spacing(rising) : spacing(falling);
  const frequency = period > 0 ? 1 / period : NaN;
  const duty = period > 0 && Number.isFinite(positiveWidth) ? positiveWidth / period : NaN;

  return {
    hasEdges: true, base, top, amplitude, rising, falling,
    positiveWidth, negativeWidth, period, frequency, duty,
    riseTime: rise.t, fallTime: fall.t, riseAtLimit: rise.atLimit, fallAtLimit: fall.atLimit,
  };
}

/**
 * Locate the trigger crossing near `expected` (sample index) so the time axis
 * can put t = 0 exactly on it. Returns `expected` when no crossing is close.
 */
export function refineTriggerIndex(
  v: number[], level: number, rising: boolean, expected: number, tolerance = 3,
): number {
  let best = expected, bestDist = Infinity;
  const lo = Math.max(0, Math.floor(expected - tolerance - 1));
  const hi = Math.min(v.length - 2, Math.ceil(expected + tolerance));
  for (let i = lo; i <= hi; i++) {
    const ok = rising ? v[i] < level && v[i + 1] >= level : v[i] > level && v[i + 1] <= level;
    if (!ok) continue;
    const x = cross(v, i, level);
    const d = Math.abs(x - expected);
    if (d < bestDist) { best = x; bestDist = d; }
  }
  return best;
}

/** Linearly interpolated value at x on a monotonic xs grid; NaN outside. */
export function valueAtX(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 0 || x < xs[0] || x > xs[n - 1]) return NaN;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (xs[m] <= x) lo = m; else hi = m;
  }
  const span = xs[hi] - xs[lo];
  return span === 0 ? ys[lo] : ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / span;
}
