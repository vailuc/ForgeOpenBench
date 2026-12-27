import { describe, it, expect } from "vitest";
import { assessSampling } from "../samplingValidity";

describe("assessSampling — the undersampling confession", () => {
  it("stays silent when the rate is generous (1 kHz at 128 kHz continuous)", () => {
    const v = assessSampling(1_000, 128_000);
    expect(v.severity).toBe("faithful");
    expect(v.hint).toBeNull();
    expect(v.samplesPerPeriod).toBeCloseTo(128, 0);
  });

  it("confesses approximate shape when samples-per-period drops below 10", () => {
    // 20 kHz PWM on a 128 kHz continuous stream: 6.4 samples/period —
    // edges mangle, duty reads roughly right, shape lies.
    const v = assessSampling(20_000, 128_000);
    expect(v.severity).toBe("approximate");
    expect(v.hint).toBeTruthy();
    expect(v.samplesPerPeriod).toBeCloseTo(6.4, 1);
  });

  it("confesses unfaithful when fewer than 4 samples per period", () => {
    // 50 kHz timer output at 128 kHz: 2.56 samples/period — the trace is
    // a jagged stand-in for a square wave and must say so.
    const v = assessSampling(50_000, 128_000);
    expect(v.severity).toBe("unfaithful");
    expect(v.hint).toBeTruthy();
  });

  it("one-shot at full rate acquits the same signal — the remedy is real", () => {
    expect(assessSampling(50_000, 1_000_000).severity).toBe("faithful");
    expect(assessSampling(20_000, 1_000_000).severity).toBe("faithful");
  });

  it("silence when frequency is unknown — no evidence, no accusation", () => {
    const v = assessSampling(NaN, 128_000);
    expect(v.severity).toBe("faithful");
    expect(v.hint).toBeNull();
  });

  it("edge-speed evidence convicts even when frequency is comfortable", () => {
    // 4 kHz square at 128 kHz is 32 samples/period — comfortable — but
    // edges transitioning inside one sample mean the shape still lies.
    const v = assessSampling(4_000, 128_000, { edgesAtLimit: true });
    expect(v.severity).not.toBe("faithful");
    expect(v.hint).toBeTruthy();
  });

  it("edge evidence alone (frequency unknown) still convicts", () => {
    const v = assessSampling(NaN, 128_000, { edgesAtLimit: true });
    expect(v.severity).toBe("approximate");
  });

  it("never upgrades past unfaithful and never downgrades evidence", () => {
    const v = assessSampling(50_000, 128_000, { edgesAtLimit: true });
    expect(v.severity).toBe("unfaithful");
  });

  it("treats a non-positive rate as no evidence", () => {
    expect(assessSampling(1_000, 0).severity).toBe("faithful");
  });
});
