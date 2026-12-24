import { describe, it, expect } from "vitest";
import { analyzePulses, refineTriggerIndex, valueAtX } from "../pulseMetrics";
import { DsoService } from "../DsoService";
import { DsoCommand, MeterMode } from "../types";
import capture from "./fixtures/pokit-pulse-trig512.json";

function square(n: number, periodSamples: number, highSamples: number, lo = 0, hi = 5): number[] {
  return Array.from({ length: n }, (_, i) => (i % periodSamples < highSamples ? hi : lo));
}

describe("analyzePulses", () => {
  it("measures the real Pokit pulse capture (single 1.5 ms pulse)", () => {
    const m = analyzePulses(capture.volts, capture.sampleRate);
    expect(m.hasEdges).toBe(true);
    expect(m.rising).toHaveLength(1);
    expect(m.falling).toHaveLength(1);
    expect(m.rising[0]).toBeGreaterThan(510);
    expect(m.rising[0]).toBeLessThan(513);
    expect(m.positiveWidth * 1e3).toBeCloseTo(1.5, 1);
    expect(m.top).toBeGreaterThan(3.2);
    expect(m.base).toBeLessThan(0.4);
    // edges are faster than one 9.8 µs sample
    expect(m.riseAtLimit).toBe(true);
    expect(m.riseTime).toBeLessThanOrEqual(1 / capture.sampleRate);
    // one pulse: no period
    expect(Number.isNaN(m.period)).toBe(true);
  });

  it("measures period, frequency, duty and widths of a pulse train", () => {
    const rate = 100_000;
    const v = square(2000, 100, 25); // 1 kHz, 25 % duty
    const m = analyzePulses(v, rate);
    expect(m.hasEdges).toBe(true);
    expect(m.frequency).toBeCloseTo(1000, 0);
    expect(m.duty).toBeCloseTo(0.25, 2);
    expect(m.positiveWidth * 1e6).toBeCloseTo(250, 0);
    expect(m.negativeWidth * 1e6).toBeCloseTo(750, 0);
  });

  it("interpolates a slow ramp's 10-90 % rise time", () => {
    const rate = 1000;
    // 0 V for 50 samples, linear ramp to 10 V over 100 samples, then flat
    const v = [
      ...Array(50).fill(0),
      ...Array.from({ length: 100 }, (_, i) => (i + 1) * 0.1),
      ...Array(150).fill(10),
    ];
    const m = analyzePulses(v, rate);
    expect(m.rising).toHaveLength(1);
    expect(m.riseTime * 1e3).toBeCloseTo(80, 0); // 10 % -> 90 % of a 100-sample ramp
    expect(m.riseAtLimit).toBe(false);
  });

  it("reports no edges for noise alone", () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    const v = Array.from({ length: 1000 }, () => 0.15 + rnd() * 0.3);
    expect(analyzePulses(v, 100_000).hasEdges).toBe(false);
  });
});

describe("refineTriggerIndex", () => {
  it("snaps to the interpolated crossing near the expected index", () => {
    const i = refineTriggerIndex(capture.volts, capture.triggerLevel, true, capture.triggerSample);
    expect(i).toBeGreaterThan(511);
    expect(i).toBeLessThanOrEqual(512);
  });
  it("keeps the expected index when there is no crossing nearby", () => {
    expect(refineTriggerIndex([0, 0, 0, 0, 0], 1, true, 2)).toBe(2);
  });
});

describe("valueAtX", () => {
  it("interpolates and returns NaN outside", () => {
    expect(valueAtX([0, 1, 2], [0, 10, 20], 1.5)).toBe(15);
    expect(Number.isNaN(valueAtX([0, 1], [0, 1], 5))).toBe(true);
  });
});

describe("DsoService extended settings", () => {
  const base = {
    command: DsoCommand.RisingEdgeTrigger, triggerLevel: 2, mode: MeterMode.DcVoltage,
    range: 2, samplingWindowUs: 10000, numberOfSamples: 1024,
  };
  it("encodes the original 13-byte packet without a trigger sample", () => {
    expect(DsoService.encodeSettings(base).byteLength).toBe(13);
  });
  it("appends trigger sample, role and group (17 bytes)", () => {
    const buf = DsoService.encodeSettings({ ...base, triggerSample: 512 });
    const dv = new DataView(buf);
    expect(buf.byteLength).toBe(17);
    expect(dv.getUint16(13, true)).toBe(512);
    expect(dv.getUint8(15)).toBe(0);
    expect(dv.getUint8(16)).toBe(0);
  });
  it("parses the trigger sample from 22-byte metadata (bytes logged from a Pokit Pro)", () => {
    const hex = "00" + "4f4e8437" + "01" + "05" + "10270000" + "0004" + "00900100" + "0002" + "000000";
    const bytes = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
    const m = DsoService.parseMetadata(new DataView(bytes.buffer));
    expect(m.numberOfSamples).toBe(1024);
    expect(m.samplingRate).toBe(102400);
    expect(m.triggerSample).toBe(512);
  });
  it("leaves triggerSample undefined for 17-byte metadata", () => {
    const m = DsoService.parseMetadata(new DataView(new ArrayBuffer(17)));
    expect(m.triggerSample).toBeUndefined();
  });
});
