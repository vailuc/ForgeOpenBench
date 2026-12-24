import type { TriggerState } from "./scopeTypes";

// AC coupling removes what is slower than this, like the AC input of a bench scope
const AC_CUTOFF_HZ = 10;
// HF and LF reject cut above and below this
const REJECT_CUTOFF_HZ = 50e3;
// Noise reject ignores wiggles smaller than this, in divisions of the trigger source
const NOISE_REJECT_DIVS = 0.5;

const smoothing = (cutoffHz: number, rate: number) => 1 - Math.exp((-2 * Math.PI * cutoffHz) / rate);

/** Follows the DC level of a channel across chunks, so it also works when less than a period is on screen. */
export class DcTracker {
  level: number | null = null;

  /** Updates the level with new samples; with `remove`, also subtracts it from them. */
  process(samples: number[], rate: number, remove: boolean): void {
    if (samples.length === 0) return;
    const alpha = smoothing(AC_CUTOFF_HZ, rate);
    let level = this.level ?? samples.reduce((a, b) => a + b, 0) / samples.length;
    for (let i = 0; i < samples.length; i++) {
      level += alpha * (samples[i] - level);
      if (remove) samples[i] -= level;
    }
    this.level = level;
  }
}

function lowPass(samples: number[], cutoffHz: number, rate: number): number[] {
  const alpha = smoothing(cutoffHz, rate);
  let y = samples[0] ?? 0;
  return samples.map(v => (y += alpha * (v - y)));
}

/** The trigger source's samples as the trigger sees them. `dc` is the DC level still in `samples`. */
export function triggerSamples(samples: number[], coupling: TriggerState["coupling"], rate: number, dc: number, vDiv: number): number[] {
  switch (coupling) {
    case "ac":
      return samples.map(v => v - dc);
    case "hfrej":
      return lowPass(samples, REJECT_CUTOFF_HZ, rate);
    case "lfrej": {
      const low = lowPass(samples, REJECT_CUTOFF_HZ, rate);
      return samples.map((v, i) => v - low[i]);
    }
    case "noiserej": {
      // Hysteresis: the output moves only when the input is more than half the band away from it
      const half = (NOISE_REJECT_DIVS * vDiv) / 2;
      let y = samples[0] ?? 0;
      return samples.map(v => (y = Math.min(v + half, Math.max(v - half, y))));
    }
    default:
      return samples;
  }
}
