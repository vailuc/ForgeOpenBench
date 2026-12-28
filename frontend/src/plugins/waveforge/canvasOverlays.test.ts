import { describe, expect, it, vi } from "vitest";
import type uPlot from "uplot";
import { groundMarkerPlacement, makeDrawGroundMarkers, makeDrawTriggerLine } from "./canvasOverlays";

// A 100 px high plot whose y scale currently shows min..max volts.
function fakePlot(min: number, max: number) {
  const ctx = {
    save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), fillText: vi.fn(),
  };
  const plot = {
    ctx,
    bbox: { left: 0, top: 0, width: 200, height: 100 },
    valToPos: (v: number) => 100 - ((v - min) / (max - min)) * 100,
  };
  return { ctx, plot: plot as unknown as uPlot };
}

describe("trigger level line", () => {
  const draw = makeDrawTriggerLine({ getLevel: () => 1, viewMode: "time" });

  it("follows the y scale after a zoom or pan", () => {
    const { ctx, plot } = fakePlot(0, 2);
    draw(plot);
    expect(ctx.moveTo).toHaveBeenCalledWith(0, 50);
  });

  it("sits on its level on the scale of the trigger source", () => {
    const { ctx, plot } = fakePlot(0, 2);
    const valToPos = vi.fn((_v: number, scale: string) => (scale === "y2" ? 30 : 70));
    makeDrawTriggerLine({ getLevel: () => 1, viewMode: "time", getScale: () => "y2" })({ ...plot, valToPos } as unknown as uPlot);
    expect(ctx.moveTo).toHaveBeenCalledWith(0, 30);
  });

  it("is not drawn when its level is outside the view", () => {
    const { ctx, plot } = fakePlot(2, 4);
    draw(plot);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });
});

describe("ground markers", () => {
  it("hold an off-screen level at the edge it is beyond", () => {
    expect(groundMarkerPlacement(50, 0, 100, 7)).toEqual({ y: 50, off: null });
    expect(groundMarkerPlacement(-20, 0, 100, 7)).toEqual({ y: 7, off: "above" });
    expect(groundMarkerPlacement(140, 0, 100, 7)).toEqual({ y: 93, off: "below" });
    expect(groundMarkerPlacement(98, 0, 100, 7)).toEqual({ y: 93, off: null });
  });

  it("mark each channel's 0 V on its own scale, side by side when they overlap", () => {
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      closePath: vi.fn(), fill: vi.fn(), fillText: vi.fn(),
    };
    const levels: Record<string, number> = { y: 60, y2: 63 };
    const plot = {
      ctx, bbox: { left: 10, top: 0, width: 200, height: 100 },
      valToPos: (v: number, scale: string) => (v === 0 ? levels[scale] : NaN),
    } as unknown as uPlot;
    const draw = makeDrawGroundMarkers({
      getMarkers: () => [{ label: "1", color: "#F59E0B", scale: "y" }, { label: "2", color: "#60A5FA", scale: "y2" }],
    });
    draw(plot);
    expect(ctx.fillText).toHaveBeenNthCalledWith(1, "1", expect.any(Number), 60);
    expect(ctx.fillText).toHaveBeenNthCalledWith(2, "2", expect.any(Number), 63);
    expect(ctx.moveTo.mock.calls).toEqual([[10, 53], [30, 56]]);

    levels.y2 = 20;
    ctx.moveTo.mockClear();
    draw(plot);
    expect(ctx.moveTo.mock.calls).toEqual([[10, 53], [10, 13]]);
  });
});
