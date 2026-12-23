import { describe, it, expect } from "vitest";
import { MeterMode, dsoRangesForMode, migrateLegacyDsoRange, rangeOrLargest, rangesForMode, type RangeOption } from "../types";

const labels = (table: RangeOption[]) => table.map((r) => r.label);

describe("range tables (dokit PokitPro / PokitMeter)", () => {
  it("has the Pokit Pro ranges", () => {
    expect(labels(dsoRangesForMode(MeterMode.DcVoltage, "pro"))).toEqual(["250 mV", "2 V", "10 V", "30 V", "60 V", "125 V", "400 V", "600 V"]);
    expect(labels(dsoRangesForMode(MeterMode.AcCurrent, "pro"))).toEqual(["500 µA", "2 mA", "10 mA", "125 mA", "300 mA", "3 A", "10 A"]);
    expect(rangesForMode(MeterMode.Capacitance, "pro")).toHaveLength(3);
  });

  it("has the Pokit Meter ranges", () => {
    expect(labels(dsoRangesForMode(MeterMode.AcVoltage, "meter"))).toEqual(["300 mV", "2 V", "6 V", "12 V", "30 V", "60 V"]);
    expect(labels(dsoRangesForMode(MeterMode.DcCurrent, "meter"))).toEqual(["10 mA", "30 mA", "150 mA", "300 mA", "2 A"]);
    expect(rangesForMode(MeterMode.Resistance, "meter")).toHaveLength(8);
    expect(rangesForMode(MeterMode.Capacitance, "meter")).toEqual([]); // no capacitance mode
  });

  it("uses the Pokit Pro tables while the model is unknown", () => {
    expect(rangesForMode(MeterMode.DcVoltage)).toBe(rangesForMode(MeterMode.DcVoltage, "pro"));
  });

  it("has no DSO ranges outside voltage and current", () => {
    expect(dsoRangesForMode(MeterMode.Resistance, "pro")).toEqual([]);
  });
});

describe("rangeOrLargest", () => {
  it("keeps a range the model has and otherwise picks its largest", () => {
    const meterVolts = dsoRangesForMode(MeterMode.DcVoltage, "meter");
    expect(rangeOrLargest(meterVolts, 2)).toBe(2);
    expect(rangeOrLargest(meterVolts, 7)).toBe(5); // Pokit Pro 600 V -> Pokit Meter 60 V
  });
});

describe("migrateLegacyDsoRange", () => {
  it("maps each old voltage byte to the same or next larger Pokit Pro range", () => {
    // old table: 10mV 50mV 250mV 1V 2V 10V 30V 60V 125V 200V
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((b) => migrateLegacyDsoRange(true, b))).toEqual([0, 0, 0, 1, 1, 2, 3, 4, 5, 6]);
  });

  it("maps each old current byte to the same or next larger Pokit Pro range", () => {
    // old table: 10µA 100µA 500µA 2mA 10mA 125mA 300mA 1A 2A
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((b) => migrateLegacyDsoRange(false, b))).toEqual([0, 0, 0, 1, 2, 3, 4, 5, 5]);
  });

  it("falls back to a safe default for unknown bytes", () => {
    expect(migrateLegacyDsoRange(true, 42)).toBe(2);
    expect(migrateLegacyDsoRange(false, 42)).toBe(0);
  });
});
