import { expect, it, vi } from "vitest";
import { handleAcquireMode, type AcquireCtx } from "./acquireModes";
import { findTriggerIndex, renderNow, type RenderCtx } from "./renderEngine";
import type { TriggerState } from "./scopeTypes";

const RATE = 1e6;
const WINDOW = 2000; // samples in 2 ms
const trigger: TriggerState = { source: "ch1", level: 0.5, slope: "rise", mode: "normal", coupling: "dc", holdoff: 0 };
// 1 kHz square wave, two windows long, starting at any phase like the live buffer does
const square = (phase: number) => Array.from({ length: 2 * WINDOW }, (_, i) => (i + phase) % 1000 >= 500 ? 1 : 0);
const phases = Array.from({ length: 20 }, (_, i) => i * 50 + 7);

it("finds a trigger with a complete window around it at every buffer phase", () => {
  for (const phase of phases) {
    const signal = square(phase);
    const i = findTriggerIndex(signal, trigger, RATE, WINDOW);
    expect([signal[i - 1], signal[i]]).toEqual([0, 1]);
    expect(i).toBeGreaterThanOrEqual(WINDOW * 0.25);
    expect(signal.length - i).toBeGreaterThanOrEqual(WINDOW * 0.75);
  }
});

it("draws the live trace with the trigger a quarter into the window", () => {
  for (const phase of phases) {
    let x = { min: 0, max: 0 };
    const plot = {
      width: 1000, setData: vi.fn(),
      setScale: (key: string, range: { min: number; max: number }) => { if (key === "x") x = range; },
    };
    const vertical = { position: 0, vDiv: 1 };
    const ctx = {
      plotRef: { current: plot }, overviewPlotRef: { current: null }, viewMode: "time", windowMs: 2,
      sampleRateRef: { current: RATE }, mathRef: { current: { enabled: false } }, phosphorEnabledRef: { current: false },
      horizontalRef: { current: { acquireMode: "normal", rollMode: false, position: 0 } }, triggerRef: { current: trigger },
      ch1VerticalRef: { current: vertical }, ch2VerticalRef: { current: vertical }, phosphorTracesRef: { current: [] },
      plotThrottleRef: { current: 0 }, forceTriggerRef: { current: null }, chunkTimesRef: { current: [] },
      renderCountRef: { current: 0 }, renderRateT0Ref: { current: 0 },
    } as unknown as RenderCtx;
    const signal = square(phase);
    renderNow(ctx, signal, signal, 0);
    const edge = Math.round((x.min + (x.max - x.min) * 0.25) * RATE + 0.5);
    expect([signal[edge - 1], signal[edge]]).toEqual([0, 1]);
  }
});

it("averaging keeps a repeating waveform sharp", () => {
  const draw = vi.fn();
  const ctx = {
    mode: "averaging", windowMs: 2, nowPerf: 0, lastTriggerAtRef: { current: -Infinity }, triggerRef: { current: trigger }, sampleRateRef: { current: RATE },
    horizontalRef: { current: { averageCount: phases.length } }, renderNow: draw,
    avgAccumCountRef: { current: 0 }, avgBuf1Ref: { current: [] }, avgBuf2Ref: { current: [] },
  } as unknown as AcquireCtx;
  for (const phase of phases) {
    ctx.sourceBuf = ctx.ch1Buf = ctx.ch2Buf = square(phase);
    handleAcquireMode(ctx);
  }
  expect(draw).toHaveBeenCalledOnce();
  const average: number[] = draw.mock.calls[0][0];
  expect(average).toHaveLength(WINDOW);
  expect(average.every(v => Math.abs(v - Math.round(v)) < 1e-9)).toBe(true);
});
