import { describe, expect, it } from "vitest";
import { createSeamDetector } from "./streamSeams";

// nominal frame pacing: ~33.3ms between frames at the default 30fps target
const FRAME_US = 33_333;
const RATE = 1_000_000;

function feed(det: ReturnType<typeof createSeamDetector>, deltasUs: number[], startUs = 0): boolean[] {
  let ts = startUs;
  const out: boolean[] = [];
  for (const d of deltasUs) {
    ts += d;
    out.push(det.push(ts, RATE));
  }
  return out;
}

describe("createSeamDetector", () => {
  it("is silent on a healthy steady stream", () => {
    const det = createSeamDetector();
    const seams = feed(det, [FRAME_US, FRAME_US, FRAME_US, FRAME_US, FRAME_US]);
    expect(seams).toEqual([false, false, false, false, false]);
  });

  it("tolerates ordinary jitter without crying seam", () => {
    const det = createSeamDetector();
    const jittered = [FRAME_US, FRAME_US * 1.2, FRAME_US * 0.9, FRAME_US * 1.1, FRAME_US];
    expect(feed(det, jittered)).toEqual([false, false, false, false, false]);
  });

  it("convicts exactly the frame after a dropped frame", () => {
    const det = createSeamDetector();
    // calibrate healthy, then one frame dropped: double-wide delta
    const deltas = [FRAME_US, FRAME_US, FRAME_US, FRAME_US * 2, FRAME_US];
    const seams = feed(det, deltas);
    expect(seams[3]).toBe(true);
    expect(seams.filter(Boolean)).toHaveLength(1);
  });

  it("does not let seam deltas corrupt the calibration", () => {
    const det = createSeamDetector();
    // after the seam, pacing returns to normal — the very next frame must not
    // itself read as a seam (calibration unmoved by the double-wide delta)
    const deltas = [FRAME_US, FRAME_US, FRAME_US * 2.5, FRAME_US, FRAME_US];
    const seams = feed(det, deltas);
    expect(seams[2]).toBe(true);
    expect(seams[3]).toBe(false);
    expect(seams[4]).toBe(false);
  });

  it("treats a backward step as a seam by definition", () => {
    const det = createSeamDetector();
    const deltas = [FRAME_US, FRAME_US, -5000, FRAME_US];
    const seams = feed(det, deltas);
    expect(seams[2]).toBe(true);
  });

  it("resets silently on a rate change — a new frame duration is not a seam", () => {
    const det = createSeamDetector();
    feed(det, [FRAME_US, FRAME_US, FRAME_US]);
    // user switches sample rate: frame duration shrinks 10x
    expect(det.push(1_000_000, 500_000)).toBe(false);
    expect(det.push(1_000_000 + FRAME_US / 10, 500_000)).toBe(false);
  });

  it("reset() starts a fresh capture clean", () => {
    const det = createSeamDetector();
    feed(det, [FRAME_US, FRAME_US, FRAME_US]);
    det.reset();
    expect(det.push(1000, RATE)).toBe(false);
    expect(det.push(1000 + FRAME_US, RATE)).toBe(false);
  });

  it("convicts sustained dropping run after run", () => {
    const det = createSeamDetector();
    // heavy backpressure: half the frames dropped, forever
    const deltas = [FRAME_US, FRAME_US, FRAME_US * 2, FRAME_US * 2, FRAME_US * 2];
    const seams = feed(det, deltas);
    expect(seams[2]).toBe(true);
    expect(seams[3]).toBe(true);
    expect(seams[4]).toBe(true);
  });
});
