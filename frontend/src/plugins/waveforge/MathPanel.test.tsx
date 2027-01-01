import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MathPanel } from "./MathPanel";
import type { MathState } from "./scopeTypes";

it("sets the average window in microseconds, also below 1", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let current: MathState = { enabled: true, sourceA: "ch1", sourceB: "ch2", op: "avg" };
  function Panel() {
    const [state, setState] = useState(current);
    current = state;
    return <MathPanel state={state} onChange={setState} disabled={false} />;
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Panel />));
    await act(async () => container.querySelector("button")!.click());
    const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
    const type = (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe("10");
    await type("0");
    expect(input.value).toBe("0");
    await type("0.5");
    expect(input.value).toBe("0.5");
    expect(current.avgS).toBeCloseTo(5e-7, 15);
    expect(container.querySelectorAll("select")).toHaveLength(2); // source A and Op, no source B
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
