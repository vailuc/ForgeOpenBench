import { describe, it, expect } from "vitest";
import { loadDsoSettings } from "../useDsoSettings";
import { MeterMode } from "../types";

/** A stand-in for localStorage holding one saved settings entry. */
const storage = (saved: unknown) => ({ getItem: () => (saved === undefined ? null : JSON.stringify(saved)) });

describe("loadDsoSettings", () => {
  it("uses defaults when nothing is saved or the entry is corrupt", () => {
    expect(loadDsoSettings(storage(undefined)).range).toBe(2);
    expect(loadDsoSettings({ getItem: () => "{not json" }).windowMs).toBe(10);
  });

  it("migrates ranges saved with the old, wrong range table", () => {
    // old "10 V" was byte 5 (really 125 V); it means the 10 V range, byte 2
    expect(loadDsoSettings(storage({ mode: MeterMode.DcVoltage, range: 5 })).range).toBe(2);
    // old current "125 mA" was byte 5; the corrected byte is 3
    expect(loadDsoSettings(storage({ mode: MeterMode.DcCurrent, range: 5 })).range).toBe(3);
  });

  it("keeps ranges saved with the corrected table", () => {
    expect(loadDsoSettings(storage({ range: 5, rangeTable: 2 })).range).toBe(5);
  });

  it("clamps values older versions allowed", () => {
    const s = loadDsoSettings(storage({ numSamples: 8192, triggerPos: 3, captureGapMs: 42, displayMode: "bogus" }));
    expect(s.numSamples).toBe(2048);
    expect(s.triggerPos).toBe(0.95);
    expect(s.captureGapMs).toBe(200);
    expect(s.displayMode).toBe("roll");
  });

  it("replaces a mode the scope cannot capture in", () => {
    expect(loadDsoSettings(storage({ mode: MeterMode.Idle })).mode).toBe(MeterMode.DcVoltage);
    expect(loadDsoSettings(storage({ mode: MeterMode.Resistance })).mode).toBe(MeterMode.DcVoltage);
    expect(loadDsoSettings(storage({ mode: MeterMode.AcCurrent })).mode).toBe(MeterMode.AcCurrent);
  });

  it("ignores fields of the wrong type", () => {
    expect(loadDsoSettings(storage({ windowMs: "20", continuous: "yes" }))).toMatchObject({ windowMs: 10, continuous: false });
  });
});
