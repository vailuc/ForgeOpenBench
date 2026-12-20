/**
 * Tracks one DSO capture and says when it is complete.
 *
 * The Pokit sends the "Done" metadata *before* the sample notifications, so
 * Done alone does not mean the data is in: a capture is complete once all of
 * its samples have arrived (Done, when it comes, sets the final count).
 * Starting the next capture any earlier makes the device drop the tail of the
 * current one. If samples stop arriving after Done, the caller can force
 * completion with `forceComplete` (see `awaitingSamples`).
 */
export class CaptureTracker {
  private expected = 0;
  private done = false;
  private finished = true;
  private raw: number[] = [];

  /** Start tracking a new capture of `expected` samples. */
  begin(expected: number): void {
    this.expected = expected;
    this.done = false;
    this.finished = false;
    this.raw = [];
  }

  /** Done metadata arrived; `samples` is the count the device reports. Returns true when this completes the capture. */
  markDone(samples: number): boolean {
    if (this.finished) return false;
    this.done = true;
    this.expected = samples;
    return this.tryFinish();
  }

  /** Samples arrived. Returns true when this completes the capture. */
  addSamples(samples: readonly number[]): boolean {
    if (this.finished) return false;
    for (const s of samples) this.raw.push(s);
    return this.tryFinish();
  }

  /** Finish now even if samples are missing. Returns false if already finished. */
  forceComplete(): boolean {
    if (this.finished) return false;
    this.finished = true;
    return true;
  }

  /** Done seen but samples still outstanding. */
  get awaitingSamples(): boolean {
    return this.done && !this.finished;
  }

  get isFinished(): boolean {
    return this.finished;
  }

  /** Raw samples of the current (or just finished) capture. */
  get samples(): readonly number[] {
    return this.raw;
  }

  private tryFinish(): boolean {
    if (this.raw.length >= this.expected) {
      this.finished = true;
      return true;
    }
    return false;
  }
}
