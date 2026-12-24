import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";
import type { Cursor, TriggerState } from "./scopeTypes";

type Scale = { min: number; max: number };
type Plot = { target: HTMLElement; scales: { x: Scale; y: Scale } };
// The live plots: main and overview
const plots = vi.hoisted(() => ({ all: [] as Plot[] }));
// The canvas starts at (10, 20). The plot area is 600 x 300 CSS pixels at (60, 30), to the right
// of a 50 pixel axis. bbox is in device pixels, here 1.5 per CSS pixel.
vi.mock("uplot", () => ({
  default: class MockUPlot {
    target: HTMLElement;
    scales: { x: Scale; y: Scale } = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } };
    bbox = { left: 75, top: 15, width: 900, height: 450 };
    over = { getBoundingClientRect: () => ({ left: 60, top: 30, width: 600, height: 300 }) };
    ctx = { canvas: { getBoundingClientRect: () => ({ left: 10, top: 20, width: 650, height: 340 }) } };
    constructor(_opts: unknown, _data: unknown, target: HTMLElement) { this.target = target; plots.all.push(this); }
    setScale(key: "x" | "y", scale: Scale) { this.scales[key] = scale; }
    setData() {}
    batch(fn: () => void) { fn(); }
    setSize() {}
    redraw() {}
    destroy() { plots.all.splice(plots.all.indexOf(this), 1); }
    posToVal(pos: number, key: "x" | "y") {
      const { min, max } = this.scales[key];
      return key === "x" ? min + pos / 600 * (max - min) : max - pos / 300 * (max - min);
    }
    valToPos(val: number, key: "x" | "y") {
      const { min, max } = this.scales[key];
      return key === "x" ? (val - min) / (max - min) * 600 : (max - val) / (max - min) * 300;
    }
  },
}));

const ui = vi.hoisted(() => ({
  trigger: {} as { state: TriggerState },
  toolbar: {} as { onStop: () => void },
  cursors: {} as { onToggle: (on: boolean) => void; cursorA: Cursor | null },
}));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: (p: typeof ui.trigger) => { ui.trigger = p; return null; } }));
vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: (p: typeof ui.toolbar) => { ui.toolbar = p; return null; } }));
vi.mock("./CursorsPanel", () => ({ CursorsPanel: (p: typeof ui.cursors) => { ui.cursors = p; return null; } }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: () => null }));
vi.mock("./MathPanel", () => ({ MathPanel: () => null }));
vi.mock("./MeasurementBar", () => ({ MeasurementBar: () => null }));
vi.mock("./MeasurementsPanel", () => ({ MeasurementsPanel: () => null }));

import { WaveformDsoView } from "./WaveformDsoView";

let container: HTMLDivElement;
let root: Root;
const transport = {
  deviceInfo: { name: "fake" },
  configure: async () => {}, start: async () => {}, stop: async () => {},
  onData: () => () => {}, onStopped: () => () => {},
} as unknown as UsbTransport;
// Events at a position inside the plot area
const at = (x: number, y: number) => ({ bubbles: true, cancelable: true, button: 0, clientX: 60 + x, clientY: 30 + y });
const mouse = (target: EventTarget, type: string, x: number, y: number) =>
  act(async () => { target.dispatchEvent(new MouseEvent(type, at(x, y))); });

// Plain scales, in place of the ones from V/div and s/div
const plainScales = () => { for (const p of plots.all) p.scales = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } }; };

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  sessionStorage.setItem("waveforge:scopeState", JSON.stringify({
    trigger: { source: "ch1", level: 0, slope: "rise", mode: "auto", coupling: "dc", holdoff: 0 },
  }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => { root.render(<WaveformDsoView transport={transport} isActive connected />); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)); });
  plainScales();
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it("places a cursor where the plot is clicked, and grabs it there", async () => {
  await act(async () => { ui.cursors.onToggle(true); });
  await mouse(plots.all[0].target, "mousedown", 150, 75);
  expect(ui.cursors.cursorA).toEqual({ x: 0.25, y: 0.5 });
  await mouse(plots.all[0].target, "mousedown", 185, 75);
  await mouse(window, "mousemove", 300, 75);
  await mouse(window, "mouseup", 300, 75);
  expect(ui.cursors.cursorA).toEqual({ x: 0.5, y: 0.5 });
});

it("drags the trigger line to the mouse", async () => {
  await mouse(plots.all[0].target, "mousedown", 300, 150);
  await mouse(window, "mousemove", 300, 75);
  await mouse(window, "mouseup", 300, 75);
  expect(ui.trigger.state.level).toBeCloseTo(0.5, 9);
});

it("zooms and pans by the distance on screen, and centers on an overview click", async () => {
  await act(async () => { ui.toolbar.onStop(); });
  plainScales();
  const [main, overview] = plots.all;
  await act(async () => { main.target.dispatchEvent(new WheelEvent("wheel", { ...at(300, 150), deltaY: -1 })); });
  expect(main.scales.x.min + main.scales.x.max).toBeCloseTo(1, 9);
  expect(main.scales.y.min + main.scales.y.max).toBeCloseTo(0, 9);

  plainScales();
  await mouse(main.target, "mousedown", 300, 30);
  await mouse(window, "mousemove", 240, 30);
  await mouse(window, "mouseup", 240, 30);
  expect(main.scales.x.min).toBeCloseTo(0.1, 9);

  await mouse(overview.target, "mousedown", 450, 10);
  expect((main.scales.x.min + main.scales.x.max) / 2).toBeCloseTo(0.75, 9);
});
