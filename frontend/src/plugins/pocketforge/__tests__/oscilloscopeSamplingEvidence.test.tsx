import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import cont10kNoLock from "./fixtures/bench-frame-cont-10k-nolock.json";
import cont50kAlias from "./fixtures/bench-frame-cont-50k-alias.json";

const captureState = vi.hoisted(() => ({
  current: {
    connected: true,
    running: true,
    meta: null,
    values: [] as number[],
    lastCapture: [] as number[],
    captureTrigger: null,
    extendedSupport: null,
    updateRate: null,
    start: async () => {},
    stop: async () => {},
  },
}));

vi.mock("../useDsoCapture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../useDsoCapture")>();
  return { ...actual, useDsoCapture: () => captureState.current };
});

vi.mock("../Waveform", () => ({
  Waveform: () => null,
}));

import { OscilloscopeView } from "../OscilloscopeView";

describe("OscilloscopeView sampling evidence surface", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    localStorage.clear();
    localStorage.setItem("fob_dso_settings", JSON.stringify({ continuous: true }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("shows the undersampling confession and frame-state raster for the physical 10 kHz edge-lock failure", async () => {
    captureState.current.values = cont10kNoLock.volts;
    captureState.current.lastCapture = cont10kNoLock.volts;
    await act(async () => { root.render(<OscilloscopeView isActive />); });

    expect(container.textContent).toContain("Undersampled — trace is not the real shape");
    expect(container.textContent).toContain("frequency ambiguous —");
    expect(container.querySelector('[aria-label="frame-state evidence raster"]')).toBeTruthy();
    expect(container.textContent).toContain("frame states —");
  });

  it("shows the alias-lane confession for the physical 50 kHz continuous alias", async () => {
    captureState.current.values = cont50kAlias.volts;
    captureState.current.lastCapture = cont50kAlias.volts;
    await act(async () => { root.render(<OscilloscopeView isActive />); });

    expect(container.textContent).toContain("frequency ambiguous —");
    expect(container.textContent).toContain("lanes");
    expect(container.textContent).not.toContain("Unresolved at this rate");
  });
});
