import { describe, expect, it, vi } from "vitest";
import type uPlot from "uplot";
import { makeDrawTriggerLine } from "./canvasOverlays";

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

  it("sits on its level when the plot is offset by CH2's position", () => {
    // CH1 at 0.5 V/div, trigger source CH2 at 1 V/div and position 1: -1.5 V to 3.5 V.
    const { ctx, plot } = fakePlot(-1.5, 3.5);
    draw(plot);
    expect(ctx.moveTo).toHaveBeenCalledWith(0, 50);
  });

  it("is not drawn when its level is outside the view", () => {
    const { ctx, plot } = fakePlot(2, 4);
    draw(plot);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });
});
