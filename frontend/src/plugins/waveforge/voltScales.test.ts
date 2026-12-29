import { expect, it } from "vitest";
import type { VerticalState } from "./scopeTypes";
import { setVerticalView, voltScales } from "./voltScales";

const channel = (patch: Partial<VerticalState>): VerticalState =>
  ({ enabled: true, vDiv: 1, position: 0, coupling: "dc", probe: 1, invert: false, bwLimit: false, ...patch });

it("gives each channel its own scale, and Math the one of its source A", () => {
  const ch1 = channel({ vDiv: 1, position: -0.5 }), ch2 = channel({ vDiv: 0.5, position: 4 });
  expect(voltScales(ch1, ch2, { sourceA: "ch2" })).toEqual({
    y: { min: -5.5, max: 4.5 }, y2: { min: -0.5, max: 4.5 }, ym: { min: -0.5, max: 4.5 },
  });
  expect(voltScales(ch1, ch2, { sourceA: "ch1" }).ym).toEqual({ min: -5.5, max: 4.5 });
});

it("puts CH2's volts on the axis when CH1 is hidden", () => {
  const ch1 = channel({ enabled: false, vDiv: 1 }), ch2 = channel({ vDiv: 0.1 });
  expect(voltScales(ch1, ch2, { sourceA: "ch1" }).y).toEqual({ min: -0.5, max: 0.5 });
});

it("zooms and pans every scale by the same share", () => {
  const scales: Record<string, { min: number; max: number }> = { y: { min: -5, max: 5 }, y2: { min: 0, max: 2 }, ym: { min: -1, max: 1 } };
  const plot = { scales, setScale: (key: string, s: { min: number; max: number }) => { scales[key] = s; } };
  setVerticalView(plot as never, 0, 5);
  expect(scales).toEqual({ y: { min: 0, max: 5 }, y2: { min: 1, max: 2 }, ym: { min: 0, max: 1 } });
});
