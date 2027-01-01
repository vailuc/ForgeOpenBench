import { describe, expect, it } from "vitest";
import { bucketMinMax } from "./pixelBuckets";

describe("bucketMinMax", () => {
  it("one sample per column is the identity", () => {
    const { mins, maxs } = bucketMinMax([1, 5, 3, 9], 4);
    expect(Array.from(mins)).toEqual([1, 5, 3, 9]);
    expect(Array.from(maxs)).toEqual([1, 5, 3, 9]);
  });

  it("dense reduction keeps extremes, drops the middle", () => {
    // 8 samples into 4 columns: each column owns 2 samples
    const { mins, maxs } = bucketMinMax([1, 7, 2, 8, 3, 9, 4, 6], 4);
    expect(Array.from(mins)).toEqual([1, 2, 3, 4]);
    expect(Array.from(maxs)).toEqual([7, 8, 9, 6]);
  });

  it("a narrow spike survives at any reduction ratio", () => {
    // 1000 samples of flat zeros with a single spike at 10 — into 10 columns
    const ys = new Array(1000).fill(0);
    ys[517] = 10;
    const { maxs } = bucketMinMax(ys, 10);
    expect(Math.max(...Array.from(maxs))).toBe(10);
  });

  it("all-hole columns are holes — never fabricated zeros", () => {
    const ys = [1, 2, NaN, NaN, NaN, NaN, 3, 4];
    const { mins, maxs } = bucketMinMax(ys, 4);
    // column 0: samples 0-1 real; column 1: samples 2-3 all NaN; etc
    expect(mins[0]).toBe(1);
    expect(Number.isNaN(mins[1])).toBe(true);
    expect(Number.isNaN(maxs[1])).toBe(true);
    expect(mins[3]).toBe(3);
  });

  it("partial-hole columns reduce over present samples only", () => {
    const ys = [5, NaN];
    const { mins, maxs } = bucketMinMax(ys, 1);
    expect(mins[0]).toBe(5);
    expect(maxs[0]).toBe(5);
  });

  it("sparse windows spread samples across columns", () => {
    const { mins } = bucketMinMax([1, 2, 3], 6);
    // 3 samples over 6 columns: columns 1,3,5-ish populated, others NaN
    const real = Array.from(mins).filter((v) => !Number.isNaN(v));
    expect(real).toEqual([1, 2, 3]);
  });

  it("empty input yields empty holes", () => {
    const { mins } = bucketMinMax([], 4);
    expect(Array.from(mins).every(Number.isNaN)).toBe(true);
  });
});
