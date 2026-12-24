import { describe, expect, it } from "vitest";
import { inputRangeVpp, vDivToVpp } from "./scopeConstants";

describe("scope input ranges", () => {
  it("picks the smallest range that covers ten divisions", () => {
    expect([0.05, 0.1, 0.2, 0.5, 1, 5].map(vDivToVpp)).toEqual([1, 1, 2, 5, 10, 10]);
  });

  it("covers the volts on screen when the trace is moved off centre", () => {
    expect(inputRangeVpp(-2.5, 2.5, 1)).toBe(5);
    // 0.5 V/div moved by 3 divisions shows up to 4 V, which ±2.5 V would clip
    expect(inputRangeVpp(-1, 4, 1)).toBe(10);
  });

  it("divides by the probe factor", () => {
    expect(inputRangeVpp(-5, 5, 10)).toBe(1);
  });
});
