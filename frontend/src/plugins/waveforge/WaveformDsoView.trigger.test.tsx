import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";
import type { UsbDataChunk } from "./usbTypes";
import type { HorizontalState } from "./scopeTypes";

// The live plots; the first one is the main plot
const plots = vi.hoisted(() => ({ all: [] as { data: ArrayLike<number>[]; x: { min: number; max: number } }[] }));
vi.mock("uplot", () => ({
  default: class MockUPlot {
    data: ArrayLike<number>[] = [];
    x = { min: 0, max: 1 };
    scales = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } };
    bbox = { left: 0, top: 0, width: 600, height: 300 };
    constructor() { plots.all.push(this); }
    setScale(key: string, range: { min: number; max: number }) { if (key === "x") this.x = range; }
    setData(data: ArrayLike<number>[]) { this.data = data; }
    batch(fn: () => void) { fn(); }
    setSize() {}
    redraw() {}
    destroy() { plots.all.splice(plots.all.indexOf(this), 1); }
    valToPos() { return 0; }
    posToVal() { return 0; }
  },
}));

const ui = vi.hoisted(() => ({ panel: {} as { onChange: (next: HorizontalState) => void } }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: (p: typeof ui.panel) => { ui.panel = p; return null; } }));
vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: () => null }));
vi.mock("./VerticalPanel", () => ({ VerticalPanel: () => null }));
vi.mock("./MathPanel", () => ({ MathPanel: () => null }));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: () => null }));
vi.mock("./MeasurementBar", () => ({ MeasurementBar: () => null }));
vi.mock("./MeasurementsPanel", () => ({ MeasurementsPanel: () => null }));
vi.mock("./CursorsPanel", () => ({ CursorsPanel: () => null }));

import { WaveformDsoView } from "./WaveformDsoView";

const RATE = 1_000_000;
const horizontal: HorizontalState = { sDiv: 0.0002, position: 0, acquireMode: "normal", averageCount: 16, rollMode: false };
let container: HTMLDivElement;
let root: Root;
let handler: (chunk: UsbDataChunk) => void;
const transport = {
  deviceInfo: { name: "fake" },
  configure: async () => {}, start: async () => {}, stop: async () => {},
  onData: (h: typeof handler) => { handler = h; return () => {}; },
  onStopped: () => () => {},
} as unknown as UsbTransport;

const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "log").mockImplementation(() => {});
  sessionStorage.setItem("waveforge:scopeState", JSON.stringify({ sampleRate: RATE, horizontal, trigger: { source: "ch1", level: 0.5, slope: "rise", mode: "auto", coupling: "dc", holdoff: 0 } }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => { root.render(<WaveformDsoView transport={transport} isActive connected />); });
  await wait(150);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function push(samples: number, value: (i: number) => [number, number]) {
  const data = new Uint8Array(samples * 2);
  for (let i = 0; i < samples; i++) data.set(value(i), i * 2);
  await act(async () => { handler({ mode: "dso", ts: 0, rate: RATE, width: 8, samples, b64: "", data }); });
}

// 1 kHz square wave in chunks that do not line up with its period
let sent = 0;
const pushSquare = (samples: number) =>
  push(samples, i => [(sent + i) % 1000 >= 500 ? 154 : 128, 128]).then(() => { sent += samples; });

// The edge drawn a quarter into the window, and whether samples fill the window to its end
function drawnTrace() {
  const { data: [xs, ys], x } = plots.all[0];
  const t = x.min + (x.max - x.min) * 0.25;
  let i = 0;
  while (i < xs.length && xs[i] < t) i++;
  return {
    risesAtTrigger: ys[i - 1] < 0.5 && ys[i] > 0.5,
    full: xs[0] <= x.min + 2 / RATE && xs[xs.length - 1] >= x.max - 2 / RATE,
  };
}

it("keeps a full live trace on the trigger, also after s/div changes during the capture", async () => {
  for (const sDiv of [0.0002, 0.0005]) {
    await act(async () => { ui.panel.onChange({ ...horizontal, sDiv }); });
    for (let i = 0; i < 12; i++) {
      await wait(35); // longer than the 33 ms render throttle
      await pushSquare(1370);
      if (i >= 8) expect(drawnTrace()).toEqual({ risesAtTrigger: true, full: true });
    }
  }
});

it.each([1, 4])("draws the time axis at the rate of the chunks, %i times lower than the scope's", async (factor) => {
  await act(async () => { root.unmount(); });
  sessionStorage.setItem("waveforge:scopeState", JSON.stringify({ sampleRate: RATE * factor, horizontal, trigger: { source: "ch1", level: 0.5, slope: "rise", mode: "auto", coupling: "dc", holdoff: 0 } }));
  root = createRoot(container);
  await act(async () => { root.render(<WaveformDsoView transport={transport} isActive connected />); });
  await wait(150);
  for (let c = 0; c < 3; c++) {
    await wait(35); // longer than the 33 ms render throttle
    await push(4000, i => [i % 1000 < 500 ? 128 : 228, 128]);
  }
  const [xs, ys] = plots.all[0].data;
  const edges = Array.from(xs).filter((_, i) => i > 0 && (ys[i] > 1) !== (ys[i - 1] > 1));
  expect(edges[1] - edges[0]).toBeCloseTo(0.0005, 6); // half a period of 1 kHz
  expect(plots.all[0].x.max - plots.all[0].x.min).toBeCloseTo(0.002, 6); // 10 divisions
});
