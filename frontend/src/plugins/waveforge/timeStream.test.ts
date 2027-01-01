import { describe, expect, it } from "vitest";
import { createTimeStream } from "./timeStream";

describe("createTimeStream", () => {
  it("round-trips a contiguous run", () => {
    const s = createTimeStream(100);
    s.append(0, [1, 2, 3, 4]);
    expect(Array.from(s.extract(0, 4))).toEqual([1, 2, 3, 4]);
    expect(s.head()).toBe(4);
  });

  it("unwritten indices are holes (NaN)", () => {
    const s = createTimeStream(100);
    s.append(0, [1, 2]);
    s.append(5, [6]);
    const out = s.extract(0, 6);
    expect(out[0]).toBe(1);
    expect(out[1]).toBe(2);
    expect(Number.isNaN(out[2])).toBe(true);
    expect(Number.isNaN(out[3])).toBe(true);
    expect(Number.isNaN(out[4])).toBe(true);
    expect(out[5]).toBe(6);
  });

  it("the seam-shaped hole: written, hole, written — middle stays NaN", () => {
    const s = createTimeStream(100);
    s.append(0, [1, 1, 1]);
    s.append(10, [2, 2, 2]);
    const out = s.extract(0, 12);
    expect(Array.from(out.slice(0, 3))).toEqual([1, 1, 1]);
    expect(Array.from(out.slice(3, 10)).every(Number.isNaN)).toBe(true);
    expect(Array.from(out.slice(10, 12))).toEqual([2, 2]);
  });

  it("evicts by overwrite beyond capacity without corrupting the recent", () => {
    const s = createTimeStream(8);
    s.append(0, [1, 1, 1, 1, 1, 1, 1, 1]);
    s.append(8, [2, 2, 2, 2, 2, 2, 2, 2]);
    // old data fully evicted: extracting 0..8 must not resurrect the 1s
    expect(Array.from(s.extract(0, 8)).every(Number.isNaN)).toBe(true);
    expect(Array.from(s.extract(8, 16).slice(0, 8))).toEqual([2, 2, 2, 2, 2, 2, 2, 2]);
  });

  it("partial eviction boundary is honest — no zombie samples across the wrap", () => {
    const s = createTimeStream(8);
    s.append(0, [1, 1, 1, 1, 1, 1, 1, 1]);
    s.append(8, [2, 2, 2, 2]); // wraps slots 0-3 only
    const out = s.extract(0, 12);
    // indices 0..3 hold the NEW data (wrap), but extraction treats them by
    // absolute index: slots 0..3 in absolute terms are evicted (NaN), while
    // absolute 8..11 are the 2s. indices 4..7 still hold 1s legitimately.
    expect(Number.isNaN(out[0])).toBe(true);
    expect(out[4]).toBe(1);
    expect(Number.isNaN(out[8])).toBe(false);
    expect(out[8]).toBe(2);
  });

  it("reset returns the stream to pristine holes", () => {
    const s = createTimeStream(10);
    s.append(0, [1, 2, 3]);
    s.reset();
    expect(s.head()).toBe(0);
    expect(Array.from(s.extract(0, 3)).every(Number.isNaN)).toBe(true);
  });

  it("extract tolerates reversed/empty ranges", () => {
    const s = createTimeStream(10);
    s.append(0, [1, 2]);
    expect(s.extract(5, 5).length).toBe(0);
    expect(s.extract(9, 2).length).toBe(0);
  });
});
