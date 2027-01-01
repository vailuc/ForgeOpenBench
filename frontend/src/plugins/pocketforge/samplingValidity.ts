/**
 * Sampling-validity evidence for the Pokit DSO lane.
 *
 * This module deliberately does not collapse the capture into one oracle
 * verdict. It combines independent evidence channels: frequency-lock ladder,
 * frame-state hold/transition structure, edge-speed evidence, and the alias comb
 * implied by the sampling rate. The UI may summarize them, but the underlying
 * evidence remains separable and inspectable.
 */
import type { PulseMetrics } from "./pulseMetrics";
import { analyzeFrameStates, type WaveformFrameAnalysis } from "./waveformFrameStates";

export type SamplingSeverity = "faithful" | "approximate" | "unfaithful";
export type FrequencyIdentity = "narrowed" | "ambiguous" | "unknown";

export interface AliasLane {
  frequencyHz: number;
  family: "direct" | "folded";
  order: number;
}

export interface CaptureValidityEvidence {
  samplesPerPeriod: number;
  shapeSeverity: SamplingSeverity;
  shapeHint: string | null;
  frequencyLock: boolean;
  frequencySource: "pulse" | "spectral" | "none";
  pulseFrequencyHz: number;
  spectralFrequencyHz: number;
  frequencyIdentity: FrequencyIdentity;
  /** Edge transitions complete inside one sample; rise/fall time is bounded, not measured. */
  edgeLimited: boolean;
  /** Severe rail-switching with no stable hold and no frequency lock. */
  sampleScaleUnresolved: boolean;
  aliasLanes: AliasLane[];
  aliasAmbiguous: boolean;
  frameStates: WaveformFrameAnalysis;
}

const APPROXIMATE_SPP = 10;
const UNFAITHFUL_SPP = 4;
/** Pokit Pro's nominal -3 dB bandwidth. It is evidence weighting, not a brick-wall anti-alias filter. */
export const POKIT_PRO_ANALOG_BANDWIDTH_HZ = 200_000;

/**
 * The fixed-rate alias comb. A measured baseband frequency f0 is consistent
 * with the direct family f0 + kFs and the folded family (k+1)Fs - f0. The
 * comb is bounded by the nominal analog front-end bandwidth. A fast one-shot narrows the comb
 * strongly, but bandwidth is attenuation rather than a brick wall, so the
 * result is reported as narrowed rather than mathematically resolved.
 */
export function aliasComb(
  measuredFrequencyHz: number,
  sampleRateHz: number,
  maxFrequencyHz = POKIT_PRO_ANALOG_BANDWIDTH_HZ,
): AliasLane[] {
  if (!Number.isFinite(measuredFrequencyHz) || measuredFrequencyHz <= 0 || sampleRateHz <= 0 || maxFrequencyHz <= 0) return [];
  let f0 = measuredFrequencyHz % sampleRateHz;
  if (f0 > sampleRateHz / 2) f0 = sampleRateHz - f0;
  if (f0 <= 0) return [];

  const lanes = new Map<string, AliasLane>();
  for (let k = 0; k < 1000; k++) {
    const direct = f0 + k * sampleRateHz;
    const folded = (k + 1) * sampleRateHz - f0;
    let inBand = false;
    if (direct > 0 && direct <= maxFrequencyHz) {
      lanes.set(direct.toFixed(6), { frequencyHz: direct, family: "direct", order: k });
      inBand = true;
    }
    if (folded > 0 && folded <= maxFrequencyHz) {
      lanes.set(folded.toFixed(6), { frequencyHz: folded, family: "folded", order: k + 1 });
      inBand = true;
    }
    if (!inBand && direct > maxFrequencyHz && folded > maxFrequencyHz) break;
  }
  return [...lanes.values()].sort((a, b) => a.frequencyHz - b.frequencyHz);
}

export interface SpectralFrequencyEstimate {
  frequencyHz: number;
  /** Peak magnitude divided by median spectral magnitude; noise is low, periodic structure high. */
  peakToMedian: number;
  /** Fraction of total spectral energy in the peak bin. */
  energyFraction: number;
  resolutionHz: number;
}

function largestPowerOfTwo(n: number): number {
  let out = 1;
  while (out * 2 <= n) out *= 2;
  return out;
}

function fftRadix2(real: number[], imag: number[]): void {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle), wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curR = 1, curI = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = i + j + len / 2;
        const tr = real[b] * curR - imag[b] * curI;
        const ti = real[b] * curI + imag[b] * curR;
        real[b] = real[a] - tr;
        imag[b] = imag[a] - ti;
        real[a] += tr;
        imag[a] += ti;
        const nextR = curR * wr - curI * wi;
        curI = curR * wi + curI * wr;
        curR = nextR;
      }
    }
  }
}

/**
 * Estimate periodicity from the spectrum, independently of pulse-edge locking.
 * This is validity evidence, not a replacement measurement: the threshold is
 * deliberately conservative so broadband noise stays silent. Captures are
 * bounded to the largest power-of-two prefix (≤2048 in the Pokit lane).
 */
export function estimateSpectralFrequency(samples: ArrayLike<number>, sampleRateHz: number): SpectralFrequencyEstimate | null {
  const n = largestPowerOfTwo(samples.length);
  if (n < 16 || !(sampleRateHz > 0)) return null;

  let mean = 0;
  for (let i = 0; i < n; i++) mean += samples[i];
  mean /= n;
  const real = new Array<number>(n);
  const imag = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    real[i] = (samples[i] - mean) * hann;
  }
  fftRadix2(real, imag);

  const bins = n / 2;
  const magnitudes = new Array<number>(bins + 1).fill(0);
  for (let i = 1; i <= bins; i++) magnitudes[i] = Math.hypot(real[i], imag[i]);
  let peakBin = 1;
  for (let i = 2; i < bins; i++) if (magnitudes[i] > magnitudes[peakBin]) peakBin = i;
  const peak = magnitudes[peakBin];
  if (!(peak > 0)) return null;

  const nonzero = magnitudes.slice(1).filter((x) => x > 0).sort((a, b) => a - b);
  const median = nonzero.length % 2
    ? nonzero[(nonzero.length - 1) / 2]
    : (nonzero[nonzero.length / 2 - 1] + nonzero[nonzero.length / 2]) / 2;
  const energy = magnitudes.reduce((a, x) => a + x * x, 0);
  const peakToMedian = median > 0 ? peak / median : Infinity;
  const energyFraction = energy > 0 ? (peak * peak) / energy : 0;
  // Measured references: bench periodic captures are ≥56 peak/median and
  // ≥0.69 energy fraction; white/floating noise is ~3–4 and ~0.2. A noisy DC
  // rail can carry switching texture (~30 and ~0.64), so both gates are needed.
  if (peakToMedian < 40 || energyFraction < 0.35) return null;

  // Parabolic interpolation around the peak reduces FFT bin quantization.
  let offset = 0;
  if (peakBin > 1 && peakBin < bins - 1) {
    const left = magnitudes[peakBin - 1];
    const right = magnitudes[peakBin + 1];
    const denominator = left - 2 * peak + right;
    if (denominator !== 0) offset = 0.5 * (left - right) / denominator;
  }
  const resolutionHz = sampleRateHz / n;
  return {
    frequencyHz: (peakBin + offset) * resolutionHz,
    peakToMedian,
    energyFraction,
    resolutionHz,
  };
}

export function assessCaptureEvidence(
  samples: ArrayLike<number>,
  sampleRateHz: number,
  pulse: PulseMetrics,
  opts: { analogBandwidthHz?: number; inputPresent?: boolean } = {},
): CaptureValidityEvidence {
  const frameStates = analyzeFrameStates(samples);
  const pulseFrequencyHz = pulse.frequency;
  const spectral = estimateSpectralFrequency(samples, sampleRateHz);
  const pulseLocked = Number.isFinite(pulseFrequencyHz) && pulseFrequencyHz > 0;
  const frequencyHz = pulseLocked ? pulseFrequencyHz : spectral?.frequencyHz ?? NaN;
  const frequencySource: "pulse" | "spectral" | "none" = pulseLocked ? "pulse" : spectral ? "spectral" : "none";
  const frequencyLock = Number.isFinite(frequencyHz) && frequencyHz > 0;
  const samplesPerPeriod = frequencyLock && sampleRateHz > 0 ? sampleRateHz / frequencyHz : NaN;

  let shapeSeverity: SamplingSeverity = "faithful";
  if (Number.isFinite(samplesPerPeriod)) {
    if (samplesPerPeriod < UNFAITHFUL_SPP) shapeSeverity = "unfaithful";
    else if (samplesPerPeriod < APPROXIMATE_SPP) shapeSeverity = "approximate";
  }

  // The bench failure mode: rail-sized jumps on nearly every sample destroy
  // pulse locking while also preventing any stable hold from forming. This is
  // not noise by default — it is structured activity the rate cannot resolve.
  const sampleScaleUnresolved = !frequencyLock
    && opts.inputPresent !== false
    && frameStates.stats.transitionFraction >= 0.5
    && frameStates.stats.stableHoldFraction <= 0.35
    && frameStates.stats.medianStepRatio >= 0.7
    && frameStates.stats.bigJumpFraction >= 0.4
    // Rail-switching undersampling jumps by about one robust amplitude.
    // Measured floating noise has wider random outliers after the same
    // normalization (q90 ≈ 3 on the PR40 specimen), so it must not borrow
    // the severe-undersampling confession.
    && frameStates.stats.q90StepRatio <= 1.5;
  if (sampleScaleUnresolved) shapeSeverity = "unfaithful";
  // The input-presence witness is upstream evidence too: when it says the
  // frame is floating noise, no sampling confession may borrow that texture.
  if (opts.inputPresent === false) shapeSeverity = "faithful";

  const shapeHint = shapeSeverity === "faithful" ? null
    : sampleScaleUnresolved
      ? "Unresolved at this rate — no stable hold"
      : shapeSeverity === "unfaithful"
        ? "Undersampled — trace is not the real shape"
        : "Shape approximate at this rate";

  const frequencyUsable = frequencyLock && opts.inputPresent !== false;
  const aliasLanes = frequencyUsable && sampleRateHz > 0
    ? aliasComb(frequencyHz, sampleRateHz, opts.analogBandwidthHz ?? POKIT_PRO_ANALOG_BANDWIDTH_HZ)
    : [];
  const frequencyIdentity: FrequencyIdentity = !frequencyUsable ? "unknown"
    : aliasLanes.length <= 1 ? "narrowed"
      : "ambiguous";

  return {
    samplesPerPeriod,
    shapeSeverity,
    shapeHint,
    frequencyLock,
    frequencySource,
    pulseFrequencyHz,
    spectralFrequencyHz: spectral?.frequencyHz ?? NaN,
    frequencyIdentity,
    edgeLimited: opts.inputPresent === false ? false : pulse.riseAtLimit || pulse.fallAtLimit,
    sampleScaleUnresolved,
    aliasLanes,
    aliasAmbiguous: aliasLanes.length > 1,
    frameStates,
  };
}
