import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useRunHotkey } from "../useRunHotkey";

// Tell React this is a test environment, so act() works without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; });

/** Mount the hook with the given state; returns the start/stop spies. */
function mount(state: { enabled?: boolean; running?: boolean; canRun?: boolean }) {
  const start = vi.fn(), stop = vi.fn();
  function Probe() {
    useRunHotkey({ enabled: true, running: false, canRun: true, ...state, start, stop });
    return null;
  }
  const el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  act(() => root!.render(createElement(Probe)));
  return { start, stop };
}

const press = (target: EventTarget = window, init: KeyboardEventInit = {}) => {
  const down = new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(down);
  return down;
};

describe("useRunHotkey", () => {
  it("starts when stopped and stops when running", () => {
    const a = mount({ running: false });
    expect(press().defaultPrevented).toBe(true); // no page scroll
    expect(a.start).toHaveBeenCalledTimes(1);
    act(() => root!.unmount()); root = null;
    const b = mount({ running: true });
    press();
    expect(b.stop).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disconnected, on another tab, or on key repeat", () => {
    const disconnected = mount({ canRun: false }); press(); expect(disconnected.start).not.toHaveBeenCalled();
    act(() => root!.unmount()); root = null;
    const off = mount({ enabled: false }); press(); expect(off.start).not.toHaveBeenCalled();
    act(() => root!.unmount()); root = null;
    const rep = mount({}); press(window, { repeat: true }); expect(rep.start).not.toHaveBeenCalled();
  });

  it("leaves Space alone in text fields and with modifier keys", () => {
    const { start } = mount({});
    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(press(input).defaultPrevented).toBe(false);
    press(window, { ctrlKey: true });
    expect(start).not.toHaveBeenCalled();
  });

  it("still works when a slider has focus", () => {
    const { start } = mount({});
    const slider = document.createElement("input");
    slider.type = "range";
    document.body.appendChild(slider);
    press(slider);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
