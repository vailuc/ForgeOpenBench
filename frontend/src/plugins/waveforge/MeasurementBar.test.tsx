import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MeasurementBar } from "./MeasurementBar";
import type { Measurements } from "./scopeTypes";

const blank: Measurements = {
  vpp: NaN, dc: NaN, vrms: NaN, freq: NaN, period: NaN,
  riseTime: NaN, fallTime: NaN, dutyCycle: NaN,
  positiveWidth: NaN, negativeWidth: NaN,
};

async function barText(seams?: number): Promise<string> {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <MeasurementBar ch1={blank} ch2={blank} ch1Keys={[]} ch2Keys={[]} seams={seams} />
    ));
    return container.textContent ?? "";
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
}

it("is silent when the stream has no seams", async () => {
  expect(await barText(0)).not.toContain("time seams");
});

it("confesses the count when capture gaps exist", async () => {
  const text = await barText(3);
  expect(text).toContain("3 capture gaps");
  expect(text).toContain("time seams");
});

it("stays silent when the prop is absent (legacy callers)", async () => {
  expect(await barText(undefined)).not.toContain("time seams");
});
