import { describe, expect, it } from "vitest";
import { chunkStartIndex, windowIndices, indexToSeconds } from "./rollWindow";

describe("chunkStartIndex", () => {
  it("first frame starts at zero", () => {
    // 33333 samples at 1MHz = 33.333ms frame; ts marks completion
    expect(chunkStartIndex(33_333, 33_333, 1_000_000)).toBe(0);
  });

  it("consecutive frames tile contiguously", () => {
    const rate = 1_000_000;
    const samples = 33_333;
    const frameUs = (samples / rate) * 1e6;
    const i0 = chunkStartIndex(frameUs, samples, rate);
    const i1 = chunkStartIndex(frameUs * 2, samples, rate);
    expect(i1 - i0).toBe(samples);
  });

  it("never goes negative on a jittered first timestamp", () => {
    expect(chunkStartIndex(100, 33_333, 1_000_000)).toBe(0);
  });

  it("respects effective (decimated) rate", () => {
    // 4MHz hardware decimated to 1MHz effective: duration math uses effective
    expect(chunkStartIndex(66_666, 33_333, 1_000_000)).toBe(33_333);
  });
});

describe("windowIndices", () => {
  it("ends at head and spans exactly the window", () => {
    expect(windowIndices(1000, 400)).toEqual([600, 1000]);
  });

  it("clamps at zero before the stream fills the window", () => {
    expect(windowIndices(100, 400)).toEqual([0, 100]);
  });
});

describe("indexToSeconds", () => {
  it("is plain rate division", () => {
    expect(indexToSeconds(2_000_000, 1_000_000)).toBe(2);
  });
});
