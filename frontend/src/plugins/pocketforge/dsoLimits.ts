/**
 * Capture limits of the Pokit Pro DSO, measured on firmware 2.0.8 (the device
 * rejects anything outside them with ATT error 0x80):
 *  - at most 2048 samples per capture (2049 is rejected; dokit's "16,384" does
 *    not hold here, and the device's reported 28,672-sample buffer is not
 *    available to the DSO)
 *  - at most 1 MHz sampling: N samples need a window of at least N µs
 *  - above ~1024 samples the rate has to drop further: 2048 samples need
 *    ≳ 2.85 ms (≈ 720 kHz), 1408 samples ≳ 1.46 ms
 *
 * The window is what the user sees, so when the requested sample count does
 * not fit in it, the sample count is reduced rather than the window stretched.
 */
export const DSO_MAX_SAMPLES = 2048;
export const DSO_MAX_RATE_HZ = 1_000_000;
/** Above this many samples the device needs ~1.4 µs per sample. */
const FULL_RATE_MAX_SAMPLES = 1024;
const SLOW_US_PER_SAMPLE = 1.4;

/** Sample counts offered in the UI. */
export const DSO_SAMPLE_OPTIONS = [128, 256, 512, 1024, 1536, 2048];

/** Shortest window (µs) the device accepts for `samples`. */
export function minWindowUs(samples: number): number {
  return samples <= FULL_RATE_MAX_SAMPLES ? samples : Math.ceil(samples * SLOW_US_PER_SAMPLE);
}

/** Most samples that fit in a window of `windowUs` µs. */
export function maxSamplesForWindow(windowUs: number): number {
  const w = Math.floor(windowUs);
  if (w <= FULL_RATE_MAX_SAMPLES) return Math.max(1, w);
  return Math.min(DSO_MAX_SAMPLES, Math.max(FULL_RATE_MAX_SAMPLES, Math.floor(w / SLOW_US_PER_SAMPLE)));
}

/** Clamp a capture request to what the device accepts, keeping the window. */
export function planCapture(samples: number, windowUs: number): { samples: number; windowUs: number; reduced: boolean } {
  const want = Math.max(1, Math.min(DSO_MAX_SAMPLES, Math.round(samples)));
  const w = Math.max(1, Math.round(windowUs));
  const n = Math.min(want, maxSamplesForWindow(w));
  return { samples: n, windowUs: w, reduced: n < Math.round(samples) };
}

/**
 * Step for setting a trigger level on a range of ±`rangeMax` (V or A): about
 * 1/1000 of the range on a 1-2-5 sequence, e.g. 10 V → 10 mV, 2 V → 2 mV,
 * 500 µA → 0.5 µA.
 */
export function triggerLevelStep(rangeMax: number): number {
  if (!Number.isFinite(rangeMax) || rangeMax <= 0) return 0.01;
  const raw = rangeMax / 1000;
  const decade = 10 ** Math.floor(Math.log10(raw));
  const mantissa = raw / decade;
  return (mantissa >= 5 ? 5 : mantissa >= 2 ? 2 : 1) * decade;
}

/** Round `value` to a multiple of `step` without floating-point residue. */
export function roundToStep(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toPrecision(12));
}
