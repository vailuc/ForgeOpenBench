import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";
import type { UsbConfig, UsbDataChunk } from "./usbTypes";
import type { VerticalState } from "./scopeTypes";

vi.mock("uplot", () => ({
  default: class MockUPlot {
    scales = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } };
    bbox = { left: 0, top: 0, width: 600, height: 300 };
    setScale() {}
    setData() {}
    setSize() {}
    redraw() {}
    destroy() {}
    valToPos() { return 0; }
    posToVal() { return 0; }
  },
}));

// Latest panel props, so the tests can operate the scope without the panels' markup
const ui = vi.hoisted(() => ({
  vertical: {} as { ch1: VerticalState; onCh1Change: (v: VerticalState) => void },
  trigger: {} as { state: { level: number } },
  toolbar: {} as { running: boolean; onAutoSet: () => Promise<void> },
  meas: {} as { ch1: { vpp: number }; ch2: { vpp: number } },
}));
vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: (p: typeof ui.toolbar) => { ui.toolbar = p; return null; } }));
vi.mock("./VerticalPanel", () => ({ VerticalPanel: (p: typeof ui.vertical) => { ui.vertical = p; return null; } }));
vi.mock("./MeasurementBar", () => ({ MeasurementBar: (p: typeof ui.meas) => { ui.meas = p; return null; } }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: () => null }));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: (p: typeof ui.trigger) => { ui.trigger = p; return null; } }));
vi.mock("./MathPanel", () => ({ MathPanel: () => null }));
vi.mock("./MeasurementsPanel", () => ({ MeasurementsPanel: () => null }));
vi.mock("./CursorsPanel", () => ({ CursorsPanel: () => null }));

import { WaveformDsoView } from "./WaveformDsoView";

const RATE = 1_000_000;

// A scope with the same ±`amplitude` V, 1 kHz square wave on both inputs. Like the real one,
// it samples on the range it was last configured with and clips what does not fit.
// Its DC offset can also be a share of the range, so that it differs between ranges.
function fakeScope(amplitude: number, offsetShare = 0) {
  let config: UsbConfig;
  let handler: ((chunk: UsbDataChunk) => void) | null = null;
  const configs: UsbConfig[] = [];
  const stopHandlers = new Set<() => void>();
  const transport = {
    deviceInfo: { name: "fake" },
    configure: vi.fn(async (c: UsbConfig) => { config = c; configs.push(c); }),
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => { stopHandlers.forEach(h => h()); }),
    onData: vi.fn((h: (chunk: UsbDataChunk) => void) => { handler = h; return () => { handler = null; }; }),
    onStopped: vi.fn((h: () => void) => { stopHandlers.add(h); return () => { stopHandlers.delete(h); }; }),
  } as unknown as UsbTransport;
  const push = () => {
    const samples = 20_000;
    const data = new Uint8Array(samples * 2);
    const ranges = [config.voltage_range!, config.voltage_range_ch2!];
    for (let i = 0; i < samples; i++) {
      const volts = i % 1000 < 500 ? amplitude : -amplitude;
      ranges.forEach((range, ch) => {
        data[i * 2 + ch] = Math.max(0, Math.min(255, Math.round((volts / range + offsetShare) * 256) + 128));
      });
    }
    handler?.({ mode: "dso", ts: 0, rate: RATE, width: 8, samples, b64: "", data });
  };
  return { transport, configs, stopHandlers, push, last: () => configs[configs.length - 1] };
}

const vertical = (patch: Partial<VerticalState>): VerticalState =>
  ({ enabled: true, vDiv: 0.5, position: 0, coupling: "dc", probe: 1, invert: false, bwLimit: false, ...patch });

describe("WaveformDsoView input range", () => {
  let container: HTMLDivElement;
  let root: Root;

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

  const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
  const run = async (scope: ReturnType<typeof fakeScope>, state: Record<string, unknown>) => {
    sessionStorage.setItem("waveforge:scopeState", JSON.stringify({ sampleRate: RATE, ...state }));
    await act(async () => { root.render(<WaveformDsoView transport={scope.transport} isActive connected />); });
    await wait(150);
  };

  const autoSet = async (scope: ReturnType<typeof fakeScope>) => {
    let done = false;
    await act(async () => { void ui.toolbar.onAutoSet().then(() => { done = true; }); });
    for (let i = 0; i < 100 && !done; i++) {
      await act(async () => { scope.push(); });
      await wait(10);
    }
    await wait(20);
  };

  it("sets and scales each channel's range by its own probe factor", async () => {
    const scope = fakeScope(0.4);
    await run(scope, { ch1Vertical: vertical({ vDiv: 0.5, probe: 1 }), ch2Vertical: vertical({ vDiv: 0.5, probe: 10 }) });
    expect(scope.last()).toMatchObject({ voltage_range: 5, voltage_range_ch2: 1 });

    await act(async () => { scope.push(); });
    expect(ui.meas.ch1.vpp).toBeCloseTo(0.8, 1);
    expect(ui.meas.ch2.vpp).toBeCloseTo(8, 1);
  });

  it("sets each channel's range by its own V/div and position", async () => {
    const scope = fakeScope(0.4);
    await run(scope, { ch1Vertical: vertical({ vDiv: 1 }), ch2Vertical: vertical({ vDiv: 0.1, position: 2 }) });
    expect(scope.last()).toMatchObject({ voltage_range: 10, voltage_range_ch2: 2 });
  });

  it("reconfigures a running scope when V/div needs another range", async () => {
    const scope = fakeScope(0.4);
    await run(scope, { ch1Vertical: vertical({ vDiv: 1 }) });
    expect(scope.last().voltage_range).toBe(10);

    await act(async () => { ui.vertical.onCh1Change(vertical({ vDiv: 0.1 })); });
    await wait(20);
    expect(scope.last().voltage_range).toBe(1);
    await act(async () => { scope.push(); });
    expect(ui.meas.ch1.vpp).toBeCloseTo(0.8, 2);
  });

  it("applies the last V/div when it changes again during a restart", async () => {
    const scope = fakeScope(0.4);
    await run(scope, { ch1Vertical: vertical({ vDiv: 1 }) });
    let release = () => {};
    vi.mocked(scope.transport.stop).mockImplementationOnce(() => new Promise<void>(resolve => {
      release = () => { scope.stopHandlers.forEach(h => h()); resolve(); };
    }));
    await act(async () => { ui.vertical.onCh1Change(vertical({ vDiv: 0.5 })); });
    await act(async () => { ui.vertical.onCh1Change(vertical({ vDiv: 0.1 })); });
    await act(async () => { release(); });
    await wait(20);
    expect(scope.last().voltage_range).toBe(1);
    // The stop event of the restart itself must not end the capture
    expect(ui.toolbar.running).toBe(true);
  });

  it("keeps the widest range in FFT mode, which does not use V/div", async () => {
    const scope = fakeScope(0.4);
    await run(scope, { ch1Vertical: vertical({ vDiv: 0.1 }), math: { enabled: true, sourceA: "ch1", sourceB: "ch2", op: "fft" } });
    expect(scope.last().voltage_range).toBe(10);
  });

  it("keeps the widest range on an AC coupled channel, whose DC still reaches the ADC", async () => {
    const scope = fakeScope(0.4);
    await run(scope, { ch1Vertical: vertical({ vDiv: 0.1, coupling: "ac" }), ch2Vertical: vertical({ vDiv: 0.1 }) });
    expect(scope.last()).toMatchObject({ voltage_range: 10, voltage_range_ch2: 1 });
  });

  it("AutoSet measures a signal that clips on the current range", async () => {
    const scope = fakeScope(2);
    await run(scope, { ch1Vertical: vertical({ vDiv: 0.1 }) });
    await act(async () => { scope.push(); });
    expect(ui.meas.ch1.vpp).toBeLessThan(1.1);

    await autoSet(scope);
    expect(ui.vertical.ch1.vDiv).toBe(0.5);
    expect(scope.last().voltage_range).toBe(5);
  });

  it("AutoSet centers the signal on the range it ends up on", async () => {
    const scope = fakeScope(0.2, 0.05); // 0.5 V offset on ±5 V, 0.05 V on ±0.5 V
    await run(scope, { ch1Vertical: vertical({ vDiv: 0.02 }) });
    await act(async () => { scope.push(); });

    await autoSet(scope);
    expect(ui.vertical.ch1.vDiv).toBe(0.05);
    expect(scope.last().voltage_range).toBe(1);
    expect(ui.trigger.state.level).toBeCloseTo(0.05, 2);
    expect(ui.vertical.ch1.position).toBeCloseTo(1, 1);
  });
});
