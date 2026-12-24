import { expect, it, vi } from "vitest";
import { handleAcquireMode, type AcquireCtx } from "./acquireModes";
import type { TriggerState } from "./scopeTypes";

function context(trigger: Partial<TriggerState>): AcquireCtx {
  const signal = Array.from({ length: 4000 }, (_, i) => i % 1000 < 500 ? 1 : 0);
  const ctx: AcquireCtx = {
    mode: "running", sourceBuf: signal, ch1Buf: signal, ch2Buf: signal, nowPerf: 1000, vpp: 10, windowMs: 2,
    triggerRef: { current: { source: "ch1", level: 0.5, slope: "rise", mode: "normal", coupling: "dc", holdoff: 0 } },
    horizontalRef: { current: { sDiv: 0.0002, position: 0, acquireMode: "normal", averageCount: 2, rollMode: false } },
    sampleRateRef: { current: 1e6 }, plotThrottleRef: { current: 0 }, triggerArmedRef: { current: true },
    lastTriggerAtRef: { current: -Infinity },
    smartStateRef: { current: "auto" }, smartTriggerCountRef: { current: 0 }, smartMissCountRef: { current: 0 },
    rollingTriggerTimesRef: { current: [] }, rollingLockedSnapRef: { current: null },
    avgAccumCountRef: { current: 0 }, avgBuf1Ref: { current: [] }, avgBuf2Ref: { current: [] },
    phosphorTracesRef: { current: [] }, normalMissCountRef: { current: 0 }, lastAutoLevelT0Ref: { current: 0 },
    renderNow: vi.fn(), setAcquireMode: vi.fn(), setTriggerLevel: vi.fn(), stop: vi.fn(),
  };
  Object.assign(ctx.triggerRef.current, trigger);
  return ctx;
}

// Feeds a chunk every 50 ms for one second and returns how often the trace was drawn.
function drawsInOneSecond(ctx: AcquireCtx): number {
  for (let t = 0; t < 1000; t += 50) {
    ctx.nowPerf = 1000 + t;
    ctx.triggerArmedRef.current = true;
    handleAcquireMode(ctx);
  }
  return vi.mocked(ctx.renderNow).mock.calls.length;
}

it.each(["normal", "smart"] as const)("%s trigger waits for the holdoff time between triggers", (mode) => {
  expect(drawsInOneSecond(context({ mode, holdoff: 0 }))).toBe(20);
  expect(drawsInOneSecond(context({ mode, holdoff: 0.4 }))).toBe(3); // at 0, 0.4 and 0.8 s
});

it("smart trigger stays locked during a long holdoff", () => {
  const ctx = context({ mode: "smart", holdoff: 0.9 });
  ctx.smartStateRef.current = "locked";
  drawsInOneSecond(ctx);
  expect(ctx.smartStateRef.current).toBe("locked");
});

it("auto trigger ignores holdoff", () => {
  expect(drawsInOneSecond(context({ mode: "auto", holdoff: 0.4 }))).toBe(20);
});
