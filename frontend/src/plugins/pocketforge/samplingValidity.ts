/**
 * The undersampling confession — validity layer, pokit DSO lane.
 *
 * The defect this answers (issue #42): continuous mode streams at ~128 kHz
 * over BLE, an honest physical constraint — but fast signals then render as
 * distorted shapes with full confidence and no warning. The instrument knows
 * its rate and can measure the signal's frequency; every ingredient for a
 * confession exists. This module is the math of that confession, pure and
 * testable.
 *
 * Design rule (three-way consensus, maintainer + s3bs + rayyichen310): the
 * trace is never hidden or altered — the confession rides alongside it.
 * Silence is the default: no evidence, no accusation.
 *
 * The ladder, in samples per signal period (spp):
 *   spp ≥ 10   faithful    — the shape on screen can be trusted
 *   4–10       approximate — edges and duty survive roughly, shape lies
 *   < 4        unfaithful  — the trace is a jagged stand-in, not a picture
 *
 * Edge-speed evidence (`edgesAtLimit` — transitions completing inside one
 * sample, per pulseMetrics) convicts independently of frequency: even a
 * comfortable spp cannot render an edge faster than the sampling interval.
 * Evidence upgrades severity one step, never past unfaithful, and never
 * downgrades.
 */
export type SamplingSeverity = "faithful" | "approximate" | "unfaithful";

export interface SamplingVerdict {
  /** Samples per signal period; NaN when the frequency is unknown. */
  samplesPerPeriod: number;
  severity: SamplingSeverity;
  /** Chip text when there is something to confess, else null. */
  hint: string | null;
}

const APPROXIMATE_SPP = 10;
const UNFAITHFUL_SPP = 4;

const LADDER: Record<SamplingSeverity, number> = { faithful: 0, approximate: 1, unfaithful: 2 };
const RUNGS: SamplingSeverity[] = ["faithful", "approximate", "unfaithful"];

export function assessSampling(
  frequencyHz: number,
  sampleRateHz: number,
  opts: { edgesAtLimit?: boolean } = {},
): SamplingVerdict {
  const spp = Number.isFinite(frequencyHz) && frequencyHz > 0 && sampleRateHz > 0
    ? sampleRateHz / frequencyHz
    : NaN;

  let severity: SamplingSeverity = "faithful";
  if (Number.isFinite(spp)) {
    if (spp < UNFAITHFUL_SPP) severity = "unfaithful";
    else if (spp < APPROXIMATE_SPP) severity = "approximate";
  }
  if (opts.edgesAtLimit && LADDER[severity] < LADDER.unfaithful) {
    severity = RUNGS[LADDER[severity] + 1];
  }

  const hint = severity === "faithful" ? null
    : severity === "approximate"
      ? "Shape approximate at this rate — one-shot renders truth"
      : "Undersampled — trace is not the real shape; use one-shot";

  return { samplesPerPeriod: spp, severity, hint };
}
