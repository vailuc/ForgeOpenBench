/**
 * rollWindow — pure math of the time-driven roll display.
 *
 * Index/time relationships for the rolling window: where a chunk's samples
 * land in absolute stream indices, and how the visible window maps indices
 * to seconds. Kept pure so every edge is testable without a DOM.
 */

/** Absolute stream index of the first sample of a chunk.
 * The capture timestamp marks frame COMPLETION; the frame covers
 * [ts - duration, ts] at the effective rate. */
export function chunkStartIndex(captureTsUs: number, samplesPerChannel: number, rateHz: number): number {
  const durationUs = (samplesPerChannel / rateHz) * 1e6;
  return Math.max(0, Math.round(((captureTsUs - durationUs) * rateHz) / 1e6));
}

/** Visible window in absolute indices: [from, to) ending at the stream head. */
export function windowIndices(head: number, windowSamples: number): [number, number] {
  const to = head;
  return [Math.max(0, to - windowSamples), to];
}

/** Seconds-axis position of an absolute index at the given effective rate. */
export function indexToSeconds(index: number, rateHz: number): number {
  return index / rateHz;
}
