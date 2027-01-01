import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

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

const waveformProps = vi.hoisted(() => ({
  current: null as null | { xs: number[]; ys: number[] },
}));

vi.mock("../useDsoCapture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../useDsoCapture")>();
  return { ...actual, useDsoCapture: () => captureState.current };
});

vi.mock("../Waveform", () => ({
  Waveform: (props: { xs: number[]; ys: number[] }) => {
    waveformProps.current = props;
    return null;
  },
}));

import { OscilloscopeView } from "../OscilloscopeView";

describe("OscilloscopeView NULL display transform", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    localStorage.clear();
    localStorage.setItem("fob_dso_settings", JSON.stringify({ continuous: true, rangeTable: 2 }));
    captureState.current.values = new Array(256).fill(0);
    captureState.current.lastCapture = captureState.current.values;
    waveformProps.current = null;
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

  it("keeps Waveform x/y series aligned when NULL engages during direct-draw playback", async () => {
    await act(async () => { root.render(<OscilloscopeView isActive />); });

    const nullButton = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "NULL");
    expect(nullButton).toBeTruthy();
    await act(async () => { nullButton!.click(); });

    expect(waveformProps.current).not.toBeNull();
    expect(waveformProps.current!.xs.length).toBe(waveformProps.current!.ys.length);
  });
});
