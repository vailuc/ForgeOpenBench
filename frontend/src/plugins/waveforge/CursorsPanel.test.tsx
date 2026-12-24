import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CursorsPanel } from "./CursorsPanel";

async function panelText(viewMode: "time" | "fft", ax: number, bx: number): Promise<string> {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <CursorsPanel enabled onToggle={() => {}} cursorA={{ x: ax, y: 1 }} cursorB={{ x: bx, y: 2 }} viewMode={viewMode} />
    ));
    await act(async () => container.querySelector("button")!.click());
    return container.textContent ?? "";
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
}

it("shows frequencies for FFT cursors", async () => {
  const text = await panelText("fft", 1000, 1500);
  expect(text).toContain("f=1.00kHz v=1.00V");
  expect(text).toContain("f=1.50kHz v=2.00V");
  expect(text).toContain("Δf=500Hz");
  expect(text).not.toContain("ΔT");
});

it("still shows times and 1/ΔT for time cursors", async () => {
  const text = await panelText("time", 0.001, 0.002);
  expect(text).toContain("t=1.0ms v=1.00V");
  expect(text).toContain("ΔT=1.0ms");
  expect(text).toContain("1/ΔT=1.00kHz");
});
