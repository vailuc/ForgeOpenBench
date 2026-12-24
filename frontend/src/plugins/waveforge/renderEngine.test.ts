import { afterEach, expect, it, vi } from "vitest";
import { xyPaths } from "./canvasOverlays";
import { renderNow, type RenderCtx } from "./renderEngine";

afterEach(() => { vi.unstubAllGlobals(); });

it("draws XY samples in acquisition order when X decreases", () => {
  const points: number[][] = [];
  const add = (x: number, y: number) => { points.push([x, y]); };
  vi.stubGlobal("Path2D", class { moveTo = add; lineTo = add; });
  xyPaths({ data: [[2, 0, 1, 2], [2, 0, 1, 2]], valToPos: (v: number) => v * 10 } as never, 1, 0, 3);
  expect(points).toEqual([[20, 20], [0, 0], [10, 10], [20, 20]]);
});

it("scales XY to all samples, not just the first and last", () => {
  const scales: Record<string, { min: number; max: number }> = {};
  const plot = {
    width: 500, batch: (fn: () => void) => fn(), setData: vi.fn(),
    setScale: (key: string, range: { min: number; max: number }) => { scales[key] = range; },
  };
  const ctx = {
    plotRef: { current: plot }, viewMode: "xy", windowMs: 1, sampleRateRef: { current: 1e6 }, mathRef: { current: { sourceA: "ch1", sourceB: "ch2" } },
    phosphorEnabledRef: { current: false }, plotThrottleRef: { current: 0 },
    forceTriggerRef: { current: null }, chunkTimesRef: { current: [] },
  } as unknown as RenderCtx;
  renderNow(ctx, [0, 1, 0, -1, 0], [2, 0, -2, 0, 2], 1);
  expect(scales.x.min).toBeCloseTo(-1.1);
  expect(scales.x.max).toBeCloseTo(1.1);
  expect(scales.y.min).toBeCloseTo(-2.2);
  expect(scales.y.max).toBeCloseTo(2.2);
});
