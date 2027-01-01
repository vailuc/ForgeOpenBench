/**
 * Stream-seam detection — validity layer, WaveForge lane (issue #42, item 3).
 *
 * The display lane drops superseded frames to stay fresh (bridge mailbox).
 * Dropping is the correct trade for a live display — but only if the seams
 * are visible. Each capture frame carries a microsecond timestamp from the
 * capture process; healthy frames arrive spaced by the frame duration. A gap
 * in that spacing is a seam: time passed that the trace does not contain.
 *
 * The detector self-calibrates the typical inter-frame delta from healthy
 * deltas only (seam deltas never corrupt the calibration), resets silently
 * on rate changes (a new frame duration is not a seam), and treats any
 * backward step as a seam by definition — capture restarts zero the clock.
 *
 * The view should reset() on capture start/stop so a fresh run begins clean.
 */

export interface SeamDetector {
  /** Feed one chunk's capture timestamp. True when this chunk follows a seam. */
  push(captureTsUs: number, rateHz: number): boolean;
  reset(): void;
}

const DEFAULT_RATIO = 1.75;

export function createSeamDetector(ratioThreshold: number = DEFAULT_RATIO): SeamDetector {
  let lastTs: number | null = null;
  let lastRate: number | null = null;
  let typicalDelta: number | null = null;

  return {
    push(ts: number, rate: number): boolean {
      if (lastTs === null || lastRate !== rate) {
        lastTs = ts;
        lastRate = rate;
        typicalDelta = null;
        return false;
      }
      const delta = ts - lastTs;
      lastTs = ts;
      if (delta <= 0) return true;
      if (typicalDelta === null) {
        typicalDelta = delta;
        return false;
      }
      const seam = delta > typicalDelta * ratioThreshold;
      if (!seam) {
        typicalDelta = typicalDelta * 0.8 + delta * 0.2;
      }
      return seam;
    },
    reset(): void {
      lastTs = null;
      lastRate = null;
      typicalDelta = null;
    },
  };
}
