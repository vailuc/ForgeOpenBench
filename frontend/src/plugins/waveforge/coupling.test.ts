import { describe, expect, it } from "vitest";
import { DcTracker, triggerSamples } from "./coupling";
import { findTriggerIndex } from "./renderEngine";
import type { TriggerState } from "./scopeTypes";

const RATE = 1_000_000;
const trigger = (level: number, coupling: TriggerState["coupling"]): TriggerState =>
  ({ source: "ch1", level, slope: "rise", mode: "auto", coupling, holdoff: 0 });
const wave = (n: number, f: (t: number) => number) => Array.from({ length: n }, (_, i) => f(i / RATE));
const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
const crossings = (buf: number[], level: number) => buf.filter((v, i) => i > 0 && buf[i - 1] <= level && v > level).length;

describe("DC tracker", () => {
  it("keeps the shape of a square wave when a chunk holds less than a period", () => {
    // 1 kHz, 0 V and 3 V, in 100 µs chunks: each chunk alone is flat
    const dc = new DcTracker();
    let last: number[] = [];
    for (let i = 0; i < 3000; i++) {
      last = wave(100, () => (Math.floor(i / 5) % 2 ? 3 : 0));
      dc.process(last, RATE, true);
    }
    expect(last[0]).toBeCloseTo(1.5, 0);
    expect(dc.level).toBeCloseTo(1.5, 0);
  });

  it("only follows the level when it should not be removed", () => {
    const samples = [2, 4, 2, 4];
    const dc = new DcTracker();
    dc.process(samples, RATE, false);
    expect(samples).toEqual([2, 4, 2, 4]);
    expect(dc.level).toBeCloseTo(3, 2);
  });
});

describe("trigger coupling", () => {
  it("AC compares the level with the signal without its DC", () => {
    const buf = wave(4000, t => 3 + 0.1 * sine(1000, t));
    expect(findTriggerIndex(buf, trigger(0, "dc"), RATE)).toBe(-1);
    expect(findTriggerIndex(triggerSamples(buf, "ac", RATE, 3, 1), trigger(0, "ac"), RATE)).toBeGreaterThan(0);
  });

  it("HF reject keeps slow signals and LF reject keeps fast ones", () => {
    const slow = wave(4000, t => sine(1000, t)), fast = wave(4000, t => sine(400_000, t));
    const peak = (buf: number[], coupling: TriggerState["coupling"]) =>
      Math.max(...triggerSamples(buf, coupling, RATE, 0, 1).slice(1000));
    expect(peak(slow, "hfrej")).toBeGreaterThan(0.95);
    expect(peak(fast, "hfrej")).toBeLessThan(0.2);
    expect(peak(slow, "lfrej")).toBeLessThan(0.05);
    expect(peak(fast, "lfrej")).toBeGreaterThan(0.8);
  });

  it("noise reject needs half a division, and still triggers on a slow edge", () => {
    const noisy = wave(4000, t => sine(500, t) + 0.1 * sine(130_000, t));
    expect(crossings(noisy, 0)).toBeGreaterThan(2);
    expect(crossings(triggerSamples(noisy, "noiserej", RATE, 0, 1), 0)).toBe(2);
    const small = wave(4000, t => 0.2 * sine(1000, t));
    expect(crossings(triggerSamples(small, "noiserej", RATE, 0, 1), 0)).toBeLessThanOrEqual(1);
  });
});
