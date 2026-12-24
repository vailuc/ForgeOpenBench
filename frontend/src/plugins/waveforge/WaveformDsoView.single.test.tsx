import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";
import type { UsbDataChunk } from "./usbTypes";

vi.mock("uplot", () => ({
  default: class MockUPlot {
    scales = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } };
    bbox = { left: 0, top: 0, width: 600, height: 300 };
    setScale() {}
    setData() {}
    batch(fn: () => void) { fn(); }
    setSize() {}
    redraw() {}
    destroy() {}
    valToPos() { return 0; }
    posToVal() { return 0; }
  },
}));

const ui = vi.hoisted(() => ({ toolbar: {} as { running: boolean; onStop: () => void; onSingle: () => void } }));
vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: (p: typeof ui.toolbar) => { ui.toolbar = p; return null; } }));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: () => null }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: () => null }));
vi.mock("./MathPanel", () => ({ MathPanel: () => null }));
vi.mock("./MeasurementBar", () => ({ MeasurementBar: () => null }));
vi.mock("./MeasurementsPanel", () => ({ MeasurementsPanel: () => null }));
vi.mock("./CursorsPanel", () => ({ CursorsPanel: () => null }));

import { WaveformDsoView } from "./WaveformDsoView";

const RATE = 1_000_000;
let container: HTMLDivElement;
let root: Root;
let handler: ((chunk: UsbDataChunk) => void) | null = null;
let failStart = false;
const transport = {
  deviceInfo: { name: "fake" },
  configure: async () => { if (failStart) throw new Error("Not connected"); },
  start: async () => {}, stop: async () => {},
  onData: (h: typeof handler) => { handler = h; return () => { handler = null; }; },
  onStopped: () => () => {},
} as unknown as UsbTransport;
const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

// Open the page, stop the capture that starts by itself, then press Single
async function singleFromStop(level: number) {
  sessionStorage.setItem("waveforge:scopeState", JSON.stringify({
    sampleRate: RATE,
    horizontal: { sDiv: 0.0002, position: 0, acquireMode: "normal", averageCount: 16, rollMode: false },
    trigger: { source: "ch1", level, slope: "rise", mode: "auto", coupling: "dc", holdoff: 0 },
  }));
  await act(async () => { root.render(<WaveformDsoView transport={transport} isActive connected />); });
  await wait(150);
  await act(async () => { ui.toolbar.onStop(); });
  expect(ui.toolbar.running).toBe(false);
  await act(async () => { ui.toolbar.onSingle(); });
  await wait(20);
}

// 1 kHz square wave between 0 V and 1 V (±5 V range, 25.6 codes per volt)
async function pushSquare(chunks: number) {
  for (let c = 0; c < chunks; c++) {
    const data = new Uint8Array(8000).fill(128);
    for (let i = 0; i < 4000; i++) data[i * 2] = i % 1000 < 500 ? 128 : 154;
    await wait(35); // longer than the 33 ms render throttle
    await act(async () => { handler?.({ mode: "dso", ts: 0, rate: RATE, width: 8, samples: 4000, b64: "", data }); });
  }
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  failStart = false;
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("Single from stop captures one trigger and stops", async () => {
  await singleFromStop(0.5);
  expect(ui.toolbar.running).toBe(true);
  await pushSquare(4);
  expect(ui.toolbar.running).toBe(false);
});

it("Single from stop waits while nothing triggers", async () => {
  await singleFromStop(3);
  await pushSquare(4);
  expect(ui.toolbar.running).toBe(true);
});

it("Single stays stopped when the capture cannot start", async () => {
  failStart = true;
  await singleFromStop(0.5);
  expect(ui.toolbar.running).toBe(false);
});
