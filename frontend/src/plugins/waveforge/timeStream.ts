/**
 * timeStream — the time-indexed sample stream at the heart of the roll display.
 *
 * The trigger-centric pipeline keeps samples in arrival-order arrays and lets
 * the trigger logic decide what time means. The roll display inverts that:
 * time is the primary axis, and every sample lands at its absolute index.
 * Rate is constant within a capture run, so index IS time — no per-sample
 * timestamp storage needed.
 *
 * Holes are NaN. Samples never written (bridge drops, cheap-drop, device
 * stalls — anywhere time passed without data) simply never overwrite the
 * NaN the ring started with. uPlot renders NaN as a gap, so holes in the
 * stream become holes in the trace — the confession is structural, exactly
 * per the validity doctrine: you cannot misread a hole.
 *
 * Indices are absolute and monotonic within a capture run. The ring evicts
 * by overwrite; anything older than capacity is forgotten without ceremony.
 */

export interface TimeStream {
  /** Write samples starting at absolute index `startIndex`. */
  append(startIndex: number, samples: ArrayLike<number>): void;
  /**
   * Extract [fromIndex, toIndex) into a fresh Float32Array, NaN where holes.
   * Out-of-stream indices (not yet written, or evicted beyond tracking) are NaN.
   */
  extract(fromIndex: number, toIndex: number): Float32Array;
  /** Highest absolute index ever written + 1, or 0 when nothing has landed. */
  head(): number;
  /** Capacity in samples. */
  readonly capacity: number;
  reset(): void;
}

export function createTimeStream(capacity: number): TimeStream {
  const ring = new Float32Array(capacity).fill(NaN);
  // Absolute index of the oldest sample the ring currently can represent.
  // Anything before baseIndex is either never-written or evicted — both NaN.
  let headIndex = 0;

  return {
    capacity,

    append(startIndex: number, samples: ArrayLike<number>): void {
      for (let i = 0; i < samples.length; i++) {
        const idx = startIndex + i;
        if (idx >= 0) ring[idx % capacity] = samples[i];
      }
      const end = startIndex + samples.length;
      if (end > headIndex) headIndex = end;
    },

    extract(fromIndex: number, toIndex: number): Float32Array {
      const out = new Float32Array(Math.max(0, toIndex - fromIndex)).fill(NaN);
      // Samples are trustworthy only within the last `capacity` indices before
      // head — older slots may have been overwritten by newer data wrapping.
      const validFrom = Math.max(fromIndex, headIndex - capacity);
      for (let idx = Math.max(fromIndex, validFrom); idx < toIndex && idx < headIndex; idx++) {
        out[idx - fromIndex] = ring[idx % capacity];
      }
      return out;
    },

    head(): number {
      return headIndex;
    },

    reset(): void {
      ring.fill(NaN);
      headIndex = 0;
    },
  };
}
