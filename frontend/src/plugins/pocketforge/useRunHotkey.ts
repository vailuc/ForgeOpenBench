import { useEffect, useRef } from "react";

interface RunHotkeyOptions {
  /** Only listen while the scope tab is showing. */
  enabled: boolean;
  running: boolean;
  /** False while disconnected: Space then does nothing. */
  canRun: boolean;
  start: () => void;
  stop: () => void;
}

/** Fields where Space must keep its normal meaning (typing, opening a list). */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !["range", "checkbox", "radio", "button"].includes(target.type);
}

/**
 * Space starts or stops the scope (arms or disarms the trigger), so it can be
 * run with one hand, or with a USB foot pedal that sends Space.
 */
export function useRunHotkey(o: RunHotkeyOptions): void {
  // The listener reads the latest values through this ref instead of being
  // re-attached on every change.
  const live = useRef(o);
  useEffect(() => { live.current = o; });

  const { enabled } = o;
  useEffect(() => {
    if (!enabled) return;
    const isOurs = (e: KeyboardEvent) =>
      e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTextEntry(e.target);

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isOurs(e)) return;
      e.preventDefault(); // no page scroll
      if (e.repeat) return; // holding Space toggles once
      const { running, canRun, start, stop } = live.current;
      if (running) stop();
      else if (canRun) start();
    };
    // A focused button "clicks" on Space key-up; cancel that so Space never acts twice.
    const onKeyUp = (e: KeyboardEvent) => { if (isOurs(e)) e.preventDefault(); };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [enabled]);
}
