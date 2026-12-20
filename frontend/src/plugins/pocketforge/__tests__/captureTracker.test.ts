import { describe, it, expect } from "vitest";
import { CaptureTracker } from "../captureTracker";

describe("CaptureTracker", () => {
  it("completes only after Done and all samples (Done arrives first)", () => {
    const t = new CaptureTracker();
    t.begin(4);
    expect(t.markDone(4)).toBe(false);
    expect(t.awaitingSamples).toBe(true);
    expect(t.addSamples([1, 2])).toBe(false);
    expect(t.addSamples([3, 4])).toBe(true);
    expect(t.isFinished).toBe(true);
    expect(t.samples).toEqual([1, 2, 3, 4]);
  });
  it("completes on the samples alone when Done is late or lost", () => {
    const t = new CaptureTracker();
    t.begin(2);
    expect(t.addSamples([1, 2])).toBe(true);
    expect(t.markDone(2)).toBe(false);
  });
  it("uses the sample count from Done", () => {
    const t = new CaptureTracker();
    t.begin(4);
    t.markDone(2);
    expect(t.addSamples([1, 2])).toBe(true);
  });
  it("reports completion once, and can be forced", () => {
    const t = new CaptureTracker();
    t.begin(10);
    t.markDone(10);
    t.addSamples([1]);
    expect(t.forceComplete()).toBe(true);
    expect(t.forceComplete()).toBe(false);
    expect(t.addSamples([2])).toBe(false);
  });
});
