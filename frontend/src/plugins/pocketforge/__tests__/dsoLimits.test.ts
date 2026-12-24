import { describe, it, expect } from "vitest";
import { DSO_MAX_SAMPLES, maxSamplesForWindow, minWindowUs, planCapture, roundToStep, triggerLevelStep } from "../dsoLimits";

// Accepted/rejected pairs measured on a Pokit Pro, firmware 2.0.
const ACCEPTED: [number, number][] = [
  [2048, 20000], [2048, 4096], [2048, 3072], [1024, 1024], [1000, 1000], [100, 100], [512, 512], [1408, 1460],
];
const REJECTED: [number, number][] = [
  [2049, 40000], [4096, 40000], [8192, 160000], [2048, 2048], [1000, 500], [100, 50], [2048, 1000],
];

describe("Pokit Pro DSO limits", () => {
  it("never plans more than 2048 samples", () => {
    expect(planCapture(8192, 100_000).samples).toBe(DSO_MAX_SAMPLES);
    expect(planCapture(4096, 40_000)).toMatchObject({ samples: 2048, reduced: true });
  });

  it("keeps the window and reduces samples to fit 1 MHz", () => {
    expect(planCapture(1024, 100)).toEqual({ samples: 100, windowUs: 100, reduced: true });
    expect(planCapture(1024, 10_000)).toEqual({ samples: 1024, windowUs: 10_000, reduced: false });
  });

  it("plans only requests the device accepted in testing", () => {
    for (const [n, w] of REJECTED) {
      const plan = planCapture(n, w);
      expect(plan.samples).toBeLessThanOrEqual(maxSamplesForWindow(w));
      expect(minWindowUs(plan.samples)).toBeLessThanOrEqual(plan.windowUs);
      expect(plan.reduced).toBe(true);
    }
    for (const [n, w] of ACCEPTED) {
      const plan = planCapture(n, w);
      expect(minWindowUs(plan.samples)).toBeLessThanOrEqual(w);
    }
  });

  it("allows the full 2048 samples from 2.868 ms", () => {
    expect(maxSamplesForWindow(2868)).toBe(2048);
    expect(maxSamplesForWindow(2867)).toBe(2047);
    expect(maxSamplesForWindow(2000)).toBeLessThan(2048);
  });
});

describe("triggerLevelStep", () => {
  it("uses ~1/1000 of the range on a 1-2-5 step", () => {
    expect(triggerLevelStep(10)).toBeCloseTo(0.01, 12);
    expect(triggerLevelStep(2)).toBeCloseTo(0.002, 12);
    expect(triggerLevelStep(0.25)).toBeCloseTo(0.0002, 12);
    expect(triggerLevelStep(0.0005)).toBeCloseTo(5e-7, 15); // 500 µA range
    expect(triggerLevelStep(125)).toBeCloseTo(0.1, 12);
  });
  it("falls back for unknown ranges", () => {
    expect(triggerLevelStep(Infinity)).toBe(0.01);
    expect(triggerLevelStep(0)).toBe(0.01);
  });
});

describe("roundToStep", () => {
  it("rounds without floating-point residue", () => {
    expect(roundToStep(0.30000000000000004, 0.01)).toBe(0.3);
    expect(roundToStep(0.000123456, 5e-7)).toBe(0.0001235);
  });
});
