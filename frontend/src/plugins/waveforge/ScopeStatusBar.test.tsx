import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ScopeStatusBar } from "./ScopeStatusBar";
import { formatSeconds } from "./scopeConstants";
import type { TriggerState, VerticalState } from "./scopeTypes";

const channel: VerticalState = { enabled: true, vDiv: 0.5, position: 4, coupling: "dc", probe: 10, invert: false, bwLimit: false };
const trigger: TriggerState = { source: "ch1", level: 1.6, slope: "rise", mode: "normal", coupling: "dc", holdoff: 0 };

it("shows channel, timebase, delay, trigger and run state", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <ScopeStatusBar ch1={channel} ch2={{ ...channel, enabled: false, vDiv: 1, coupling: "ac", probe: 1 }}
        sDiv={2e-5} delayS={-4e-6} sampleRateLabel="16 MS/s" trigger={trigger} running={false} />
    ));
    const [ch1, ch2] = [...container.querySelectorAll("[data-channel]")].map(e => e.textContent);
    expect(ch1).toBe("1500mV/divDC10X");
    expect(ch2).toBe("21.0V/divAC1X");
    const text = container.textContent;
    expect(text).toContain("H 20µs/div 16 MS/s");
    expect(text).toContain("D -4µs");
    expect(text).toContain("T 1 ↑ 1.60V Normal");
    expect(text).toContain("STOP");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("formats delays with SI prefixes", () => {
  expect(formatSeconds(0)).toBe("0s");
  expect(formatSeconds(2.5e-5)).toBe("25µs");
  expect(formatSeconds(-0.0012)).toBe("-1.2ms");
});
