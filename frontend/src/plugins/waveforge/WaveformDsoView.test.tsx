import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { UsbTransport } from "./UsbTransport";

const uplotState = vi.hoisted(() => ({ instances: [] as { opts: { series?: unknown[] } }[] }));

vi.mock("uplot", () => ({
  default: class MockUPlot {
    opts: { series?: unknown[] };
    scales = { x: { min: 0, max: 1 }, y: { min: -1, max: 1 } };
    bbox = { left: 0, top: 0, width: 600, height: 300 };
    ctx = { canvas: document.createElement("canvas") };

    constructor(opts: { series?: unknown[] }, _data: unknown, container: HTMLElement) {
      this.opts = opts;
      uplotState.instances.push(this);
      container.appendChild(this.ctx.canvas);
    }

    setScale() {}
    setData() {}
    setSize() {}
    redraw() {}
    destroy() {}
    valToPos() { return 0; }
    posToVal() { return 0; }
  },
}));

vi.mock("./AcquireToolbar", () => ({ AcquireToolbar: () => null }));
vi.mock("./VerticalPanel", () => ({ VerticalPanel: () => null }));
vi.mock("./HorizontalPanel", () => ({ HorizontalPanel: () => null }));
vi.mock("./TriggerPanel", () => ({ TriggerPanel: () => null }));
vi.mock("./MathPanel", () => ({ MathPanel: () => null }));
vi.mock("./MeasurementBar", () => ({ MeasurementBar: () => null }));
vi.mock("./MeasurementsPanel", () => ({ MeasurementsPanel: () => null }));
vi.mock("./CursorsPanel", () => ({ CursorsPanel: () => null }));

import { WaveformDsoView } from "./WaveformDsoView";

function fakeTransport(): UsbTransport {
  return {
    configure: vi.fn(async () => {}),
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    onData: vi.fn(() => () => {}),
    onStopped: vi.fn(() => () => {}),
  } as unknown as UsbTransport;
}

describe("WaveformDsoView channel visibility", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    uplotState.instances.length = 0;
    sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it("builds main and overview plots with CH1 hidden when CH1 is disabled", async () => {
    sessionStorage.setItem("waveforge:scopeState", JSON.stringify({
      ch1Vertical: { enabled: false, vDiv: 0.5, position: 0, coupling: "dc", probe: 1, invert: false, bwLimit: false },
    }));

    await act(async () => {
      root.render(<WaveformDsoView transport={fakeTransport()} isActive={false} connected={false} />);
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    expect(uplotState.instances.length).toBeGreaterThanOrEqual(2);
    for (const plot of uplotState.instances.slice(0, 2)) {
      expect((plot.opts.series?.[1] as { show?: boolean }).show).toBe(false);
    }
  });
});
