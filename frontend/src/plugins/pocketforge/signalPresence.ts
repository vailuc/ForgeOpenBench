/**
 * Signal-presence assessment for the pokit DSO lane.
 *
 * Logic mode already knows how to say "No signal": a thresholded digital
 * input sits flat-low when nothing drives it. The DSO lane had no such
 * sense — floating-input noise rendered as if it were a live waveform.
 *
 * The discriminator is amplitude span scaled to the active range, with a
 * frequency-lock escape so genuine small periodic signals (ripple
 * measurements) are never nulled. Noise-floor constants derive from the
 * 2026-12-24 bench specimen: floating input at the 2V range measures
 * ~14mVpp; 2% of range (40mV at 2V) clears it with margin while staying
 * well below any real signal at that range.
 */

export type PresenceReason = "signal-amplitude" | "periodic-lock" | "noise-floor" | "empty";

export interface PresenceAssessment {
  present: boolean;
  reason: PresenceReason;
  /** max - min of the frame, in the input's own units */
  span: number;
}

/** Span at or above 2% of range counts as a real signal. */
const RANGE_FRACTION = 0.02;
/**
 * Backstop floor for the amplitude test, used only when the range is unknown
 * AND no noise calibration exists. Deliberately above the measured pokit
 * floating-noise specimens (12-14.4mVpp at the 2V range, 2026-12-24): the
 * first version of this constant sat at 12mV — BELOW the noise it was meant
 * to reject — and continuous-mode noise flapped across it, defeating the
 * hysteresis streak before it could ever engage.
 */
const MIN_SPAN_FLOOR = 0.025;
/** A calibrated noise floor counts double — noise twice its measured self is suspicious enough. */
const CALIBRATED_MARGIN = 2;

export function spanOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let min = samples[0], max = samples[0];
  for (let i = 1; i < samples.length; i++) {
    const v = samples[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min;
}

/**
 * Assess whether a frame carries a real signal or only floating-input noise.
 *
 * @param samples     the raw capture frame (unprocessed)
 * @param opts.rangeMax     full-scale of the active range in input units, if known
 * @param opts.frequencyHz  measured frequency from the pulse engine; finite and
 *                          positive counts as a periodic lock
 */
export function assessPresence(
  samples: ArrayLike<number>,
  opts: { rangeMax?: number; frequencyHz?: number; calibratedNoisePp?: number },
): PresenceAssessment {
  if (samples.length === 0) return { present: false, reason: "empty", span: 0 };
  const span = spanOf(samples);
  const calibrated = (opts.calibratedNoisePp ?? 0) * CALIBRATED_MARGIN;
  const threshold = Math.max((opts.rangeMax ?? 0) * RANGE_FRACTION, calibrated, MIN_SPAN_FLOOR);
  if (span >= threshold) return { present: true, reason: "signal-amplitude", span };
  const f = opts.frequencyHz;
  if (typeof f === "number" && Number.isFinite(f) && f > 0) {
    return { present: true, reason: "periodic-lock", span };
  }
  return { present: false, reason: "noise-floor", span };
}

/**
 * Hysteresis wrapper for live capture: mask only after two consecutive
 * absent frames, unmask on the first present frame. Prevents flicker when
 * continuous-mode frames alternate across the detection boundary.
 */
export class PresenceFilter {
  private absentStreak = 0;

  /** Feed one frame's presence verdict; returns true when the frame should be masked. */
  update(present: boolean): boolean {
    if (present) {
      this.absentStreak = 0;
      return false;
    }
    this.absentStreak += 1;
    return this.absentStreak >= 2;
  }

  reset(): void {
    this.absentStreak = 0;
  }
}
