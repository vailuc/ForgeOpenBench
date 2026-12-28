import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";
import type { UsbDataChunk } from "./usbTypes";
import type { TriggerState, VerticalState } from "./scopeTypes";

// The live plots; the first one is the main plot
const plots = vi.hoisted(() => ({ all: [] as { data: ArrayLike<number>[] }[] }));
vi.mock("uplot", () => ({
  default: class MockUPlot {
    data: ArrayLike<number>[] = [];
    scales = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } };
    bbox = { left: 0, top: 0, width: 600, height: 300 };
    constructor() { plots.all.push(this); }
    setScale() {}
    setData(data: ArrayLike<number>[]) { this.data = data; }
    batch(fn: () => void) { fn(); }
    setSize() {}
    redraw() {}
    destroy() { plots.all.splice(plots.all.indexOf(this), 1); }
    valToPos() { return 0; }
    posToVal() { return 0; }
  },
}));

const ui = vi.hoisted(() => ({
  trigger: {} as { state: TriggerState; onSet50Percent: () => void },
  toolbar: {} as { onAutoSet: () => void },
}));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: (p: typeof ui.trigger) => { ui.trigger = p; return null; } }));
vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: (p: typeof ui.toolbar) => { ui.toolbar = p; return null; } }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: () => null }));
vi.mock("./MathPanel", () => ({ MathPanel: () => null }));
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

async function open(ch1: Partial<VerticalState>, trigger: Partial<TriggerState>) {
  const channel = { enabled: true, vDiv: 1, position: 0, coupling: "dc", probe: 1, invert: false, bwLimit: false };
  sessionStorage.setItem("waveforge:scopeState", JSON.stringify({
    sampleRate: RATE,
    horizontal: { sDiv: 0.0002, position: 0, acquireMode: "normal", averageCount: 16, rollMode: false },
    ch1Vertical: { ...channel, ...ch1 },
    ch2Vertical: channel,
    trigger: { source: "ch1", level: 0, slope: "rise", mode: "auto", coupling: "dc", holdoff: 0, ...trigger },
  }));
  await act(async () => { root.render(<WaveformDsoView transport={transport} isActive connected />); });
  await wait(150);
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "log").mockImplementation(() => {});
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

// 1 kHz square wave, codes 178 and 228: 50 codes high, on a DC level of 75 codes
async function pushSquare(chunks: number) {
  for (let c = 0; c < chunks; c++) {
    const data = new Uint8Array(8000).fill(128);
    for (let i = 0; i < 4000; i++) data[i * 2] = i % 1000 < 500 ? 178 : 228;
    await wait(35); // longer than the 33 ms render throttle
    await act(async () => { handler({ mode: "dso", ts: 0, rate: RATE, width: 8, samples: 4000, b64: "", data }); });
  }
}
const drawn = () => {
  const ys = Array.from(plots.all[0].data[1]);
  return { min: Math.min(...ys), max: Math.max(...ys) };
};

it("removes the DC level of an AC coupled channel from the trace", async () => {
  await open({ coupling: "ac" }, {});
  await pushSquare(3);
  const { min, max } = drawn();
  expect(max).toBeGreaterThan(0);
  expect(max + min).toBeCloseTo(0, 1);
});

it("offers DC and AC, and shows a saved GND setting as DC", async () => {
  await open({ coupling: "gnd" as "dc" }, {});
  const select = Array.from(container.querySelectorAll("select")).find(s => s.querySelector('option[value="ac"]'))!;
  expect(Array.from(select.options).map(o => o.value)).toEqual(["dc", "ac"]);
  expect(select.value).toBe("dc");
  await pushSquare(3);
  expect(drawn().min).toBeGreaterThan(0);
});

it("triggers on the AC part of a signal that never reaches the level with its DC", async () => {
  await open({}, { mode: "normal", coupling: "ac" });
  await pushSquare(3);
  expect(plots.all[0].data[0]?.length ?? 0).toBeGreaterThan(0);
  expect(ui.trigger.state.level).toBe(0);
});

it("sets the 50% level for the signal the trigger sees, and AutoSet returns to DC trigger coupling", async () => {
  await open({}, { coupling: "ac", level: 1 });
  await pushSquare(3);
  await act(async () => { ui.trigger.onSet50Percent(); });
  expect(ui.trigger.state.level).toBeCloseTo(0, 1);
  await act(async () => { ui.toolbar.onAutoSet(); });
  await wait(20);
  expect(ui.trigger.state.coupling).toBe("dc");
  expect(ui.trigger.state.level).toBeGreaterThan(0.5);
});
