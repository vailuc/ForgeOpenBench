import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type uPlot from "uplot";
import { roundToStep, triggerLevelStep } from "./dsoLimits";
import { OverlayModel, scopeOverlayPlugin, type DragTarget, type OverlayState } from "./scopeOverlay";

interface MarkerOptions {
  plotRef: RefObject<uPlot | null>;
  /** x axis of the whole capture (ms), t = 0 at the trigger point. */
  xs: readonly number[];
  running: boolean;
  /** Show the trigger level line. */
  triggered: boolean;
  /** Show the trigger position flag (triggered one-shot only). */
  showTriggerPosition: boolean;
  triggerLevel: number;
  /** Trigger position for the next capture, 0..maxTriggerPos of the window. */
  triggerPos: number;
  maxTriggerPos: number;
  /** The capture on screen has a known trigger point at t = 0. */
  hasTriggerPoint: boolean;
  /** ± range of the trigger level (V or A). */
  rangeLimit: number;
  /** Offset subtracted from the plotted values (REL). */
  plotOffset: number;
  cursorsOn: boolean;
  onTriggerLevel: (level: number) => void;
  onTriggerPos: (pos: number) => void;
  onCursorsOn: (on: boolean) => void;
}

export interface ScopeMarkers {
  /** uPlot plugins drawing the markers; stable for the plot's lifetime. */
  plugins: uPlot.Plugin[];
  /** Cursor positions (ms) when cursors are on and placed. */
  cursors: readonly [number, number] | null;
  toggleCursors: () => void;
  /** Step for entering the trigger level. */
  levelStep: number;
}

/**
 * Draggable plot markers: trigger level, trigger position and cursors A/B.
 * Keeps the overlay plugin in sync with the scope settings and turns drags
 * into setting changes.
 */
export function useScopeMarkers(o: MarkerOptions): ScopeMarkers {
  const { plotRef, xs, running, cursorsOn } = o;
  const [cursorA, setCursorA] = useState<number | null>(null);
  const [cursorB, setCursorB] = useState<number | null>(null);

  const x0 = xs.length ? xs[0] : null;
  const x1 = xs.length ? xs[xs.length - 1] : null;
  const span = x0 != null && x1 != null && x1 > x0 ? { x0, x1 } : null;
  const levelStep = triggerLevelStep(o.rangeLimit);

  const overlay: OverlayState = {
    triggerLevel: o.triggered ? o.triggerLevel - o.plotOffset : null,
    triggerX: o.showTriggerPosition && span ? span.x0 + o.triggerPos * (span.x1 - span.x0) : null,
    actualTriggerX: o.hasTriggerPoint && xs.length ? 0 : null,
    cursorA: cursorsOn ? cursorA : null,
    cursorB: cursorsOn ? cursorB : null,
  };

  const onDrag = (target: DragTarget, v: number, final: boolean) => {
    if (target === "level") {
      const lim = Number.isFinite(o.rangeLimit) ? o.rangeLimit : Infinity;
      o.onTriggerLevel(Math.max(-lim, Math.min(lim, roundToStep(v + o.plotOffset, levelStep))));
    } else if (target === "trigger") {
      if (final && span) {
        const frac = Math.round(((v - span.x0) / (span.x1 - span.x0)) * 100) / 100;
        o.onTriggerPos(Math.max(0, Math.min(o.maxTriggerPos, frac)));
      }
    } else if (target === "a") setCursorA(v);
    else setCursorB(v);
  };

  // One model and one plugin for the component's lifetime; after each render
  // the model is given the current markers and drag handler.
  const [model] = useState(() => new OverlayModel());
  useEffect(() => { model.set(overlay, onDrag); });
  const plugins = useMemo(() => [scopeOverlayPlugin(model)], [model]);
  useEffect(() => {
    plotRef.current?.redraw(false);
  }, [plotRef, overlay.triggerLevel, overlay.triggerX, overlay.actualTriggerX, overlay.cursorA, overlay.cursorB]);

  /**
   * A/B near the edges (5 %/95 %) of the visible span (`inView`) or of the
   * whole capture, so the A–B measurements start out covering almost all of
   * it. (At 25 %/75 %, A landed exactly on the trigger edge at the default
   * 25 % trigger position, and the gated measurements missed that edge.)
   */
  const placeCursors = useCallback((inView: boolean) => {
    const sc = inView ? plotRef.current?.scales.x : undefined;
    const lo = sc?.min ?? x0, hi = sc?.max ?? x1;
    if (lo == null || hi == null || !(hi > lo)) return;
    setCursorA(lo + 0.05 * (hi - lo));
    setCursorB(lo + 0.95 * (hi - lo));
  }, [plotRef, x0, x1]);

  // Cursors restored as "on" have no positions yet: place them on the first complete capture.
  const unplaced = cursorsOn && (cursorA == null || cursorB == null);
  const hasSpan = span !== null;
  useEffect(() => {
    if (unplaced && hasSpan && !running) placeCursors(false);
  }, [unplaced, hasSpan, running, placeCursors]);

  const { onCursorsOn } = o;
  const toggleCursors = useCallback(() => {
    if (!cursorsOn) placeCursors(true);
    onCursorsOn(!cursorsOn);
  }, [cursorsOn, placeCursors, onCursorsOn]);

  return {
    plugins,
    cursors: cursorsOn && cursorA != null && cursorB != null ? [cursorA, cursorB] : null,
    toggleCursors,
    levelStep,
  };
}
