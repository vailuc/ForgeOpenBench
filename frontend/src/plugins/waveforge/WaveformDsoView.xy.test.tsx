import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";
import type { UsbDataChunk } from "./usbTypes";
import type { MathState } from "./scopeTypes";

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

const ui = vi.hoisted(() => ({ panel: {} as { onChange: (next: MathState) => void } }));
vi.mock("./MathPanel", () => ({ MathPanel: (p: typeof ui.panel) => { ui.panel = p; return null; } }));
vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: () => null }));
vi.mock("./VerticalPanel", () => ({ VerticalPanel: () => null }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: () => null }));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: () => null }));
vi.mock("./MeasurementBar", () => ({ MeasurementBar: () => null }));
vi.mock("./MeasurementsPanel", () => ({ MeasurementsPanel: () => null }));
vi.mock("./CursorsPanel", () => ({ CursorsPanel: () => null }));

import { WaveformDsoView } from "./WaveformDsoView";

const RATE = 1_000_000;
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
  sessionStorage.setItem("waveforge:scopeState", JSON.stringify({ sampleRate: RATE, horizontal: { sDiv: 0.0002, position: 0, acquireMode: "normal", averageCount: 16, rollMode: false } }));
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

it("plots CH2 against CH1 when XY is selected during a capture", async () => {
  await act(async () => { ui.panel.onChange({ enabled: true, sourceA: "ch1", sourceB: "ch2", op: "xy" }); });
  await push(2000, i => [128 + (i % 10), 100 - (i % 10)]);
  const { data } = plots.all[0];
  const volts = 10 / 256;
  expect(data[0][3]).toBeCloseTo(3 * volts); // X is CH1 in volts, not time
  expect(data[1][3]).toBeCloseTo(-31 * volts);
});
