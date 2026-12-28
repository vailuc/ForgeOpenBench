export const DEFAULT_AVG_S = 1e-5;

// Trailing moving average over `window` samples; the first samples average what exists so far
export function movingAverage(src: ArrayLike<number>, window: number): number[] {
  const w = Math.max(1, Math.round(window));
  const out = new Array<number>(src.length);
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= w) sum -= src[i - w];
    out[i] = sum / Math.min(i + 1, w);
  }
  return out;
}
