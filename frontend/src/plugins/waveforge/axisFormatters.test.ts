import { expect, it } from "vitest";
import type uPlot from "uplot";
import { timeAxisValues } from "./axisFormatters";

const labels = (start: number, step: number, count: number) =>
  timeAxisValues(null as unknown as uPlot, Array.from({ length: count }, (_, i) => start + i * step));

it("gives every tick its own label when ticks are closer than the unit", () => {
  expect(labels(0, 0.0002, 6)).toEqual(["0.0ms", "0.2ms", "0.4ms", "0.6ms", "0.8ms", "1.0ms"]);
  // 0.25 steps need two decimals
  expect(labels(0.01, 0.00025, 3)).toEqual(["10.00ms", "10.25ms", "10.50ms"]);
  // Zoomed in far from zero
  expect(labels(0.0005, 5e-8, 3)).toEqual(["500.00µs", "500.05µs", "500.10µs"]);
  expect(labels(1, 0.001, 3)).toEqual(["1.000s", "1.001s", "1.002s"]);
});

it("keeps the short labels when they are already distinct", () => {
  expect(labels(0, 0.002, 4)).toEqual(["0ms", "2ms", "4ms", "6ms"]);
  expect(labels(0, 2e-5, 3)).toEqual(["0.0µs", "20.0µs", "40.0µs"]);
  expect(labels(0, 0.5, 3)).toEqual(["0.00s", "0.50s", "1.00s"]);
  expect(labels(0, 1, 1)).toEqual(["0ns"]);
});
