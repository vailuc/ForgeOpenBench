import { expect, it, vi } from "vitest";
import { movingAverage } from "./movingAverage";
import { renderNow, type RenderCtx } from "./renderEngine";

const pwm = (n: number, period: number, duty: number, high: number) =>
  Array.from({ length: n }, (_, i) => (i % period < period * duty ? high : 0));

it("gives duty times the high level for a PWM averaged over one period", () => {
  const avg = movingAverage(pwm(400, 100, 0.3, 3), 100);
  expect(avg[0]).toBe(3); // only one sample so far
  for (let i = 99; i < 400; i++) expect(avg[i]).toBeCloseTo(0.9, 12);
});

it("returns the source for a window of zero", () => {
  expect(movingAverage([1, 5, 2], 0)).toEqual([1, 5, 2]);
});

function mathTrace(acquireMode: "normal" | "peak", samples: number, windowMs: number): Float64Array {
  const plot = { width: 500, setData: vi.fn(), setScale: vi.fn() };
  const vertical = { position: 0, vDiv: 1 };
  const ctx = {
    plotRef: { current: plot }, overviewPlotRef: { current: null }, viewMode: "time", windowMs, sampleRateRef: { current: 1e6 },
    mathRef: { current: { enabled: true, sourceA: "ch2", sourceB: "ch1", op: "avg", avgS: 1e-4 } },
    phosphorEnabledRef: { current: false }, horizontalRef: { current: { acquireMode, rollMode: false, position: 0 } },
    triggerRef: { current: { level: 999, slope: "rise", source: "ch1", coupling: "dc" } },
    ch1VerticalRef: { current: vertical }, ch2VerticalRef: { current: vertical }, plotThrottleRef: { current: 0 },
    forceTriggerRef: { current: null }, chunkTimesRef: { current: [] }, renderCountRef: { current: 0 }, renderRateT0Ref: { current: 0 },
  } as unknown as RenderCtx;
  renderNow(ctx, new Array(samples).fill(0), pwm(samples, 100, 0.25, 2), 1);
  return plot.setData.mock.calls[0][0][3];
}

it("takes the window in seconds", () => {
  const trace = mathTrace("normal", 1000, 1);
  expect(trace[trace.length - 1]).toBeCloseTo(0.5, 12);
});

it("averages the captured samples in peak detect mode", () => {
  const trace = mathTrace("peak", 20_000, 10);
  expect(trace.length).toBeGreaterThan(0);
  for (const v of trace) expect(v).toBeCloseTo(0.5, 9);
});
