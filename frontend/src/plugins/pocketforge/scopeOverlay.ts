import type uPlot from "uplot";

/**
 * uPlot plugin that draws the scope's markers and lets the mouse drag them:
 *  - trigger level: horizontal dashed line with a handle on the right edge
 *  - trigger position: vertical line with a "T" flag on the top edge
 *  - cursors A and B: vertical lines, with values shown by the host view
 *
 * Marker positions are in plot units (x: ms, y: V/A). The host passes a
 * getter for the current state; while a marker is dragged the plugin draws
 * the dragged value itself and reports it through the callbacks
 * (final = false while moving, true on release).
 */
export interface OverlayState {
  /** Trigger level line; null hides it. */
  triggerLevel: number | null;
  /** Where the trigger sits on the x axis (next capture's position); null hides it. */
  triggerX: number | null;
  /** Actual trigger point of the shown capture (thin line); null hides it. */
  actualTriggerX: number | null;
  cursorA: number | null;
  cursorB: number | null;
}

export type DragTarget = "level" | "trigger" | "a" | "b";

/** Called while a marker is dragged (`final` = false) and once on release (true). */
export type DragHandler = (target: DragTarget, value: number, final: boolean) => void;

const NO_MARKERS: OverlayState = { triggerLevel: null, triggerX: null, actualTriggerX: null, cursorA: null, cursorB: null };

/**
 * The link between React and the plugin. The plot (and its plugin) lives
 * longer than one React render, so instead of capturing values once, the
 * plugin reads them from this object, which the React side updates with
 * `set()` after every render.
 */
export class OverlayModel {
  state: OverlayState = NO_MARKERS;
  onDrag: DragHandler = () => {};

  set(state: OverlayState, onDrag: DragHandler): void {
    this.state = state;
    this.onDrag = onDrag;
  }
}

/** Marker colours, shared with the measurement read-out. */
export const MARKER_COLORS = {
  trigger: "#ff9f1c",
  a: "#ffd166",
  b: "#4cc9f0",
} as const;
const COLORS = MARKER_COLORS;
const HIT_PX = 7;

export function scopeOverlayPlugin(model: OverlayModel): uPlot.Plugin {
  let drag: { target: DragTarget; value: number } | null = null;
  let cleanup: (() => void) | null = null;

  const current = (): OverlayState => {
    const s = { ...model.state };
    if (drag) {
      if (drag.target === "level") s.triggerLevel = drag.value;
      if (drag.target === "trigger") s.triggerX = drag.value;
      if (drag.target === "a") s.cursorA = drag.value;
      if (drag.target === "b") s.cursorB = drag.value;
    }
    return s;
  };

  const hasScales = (u: uPlot) =>
    u.scales.x.min != null && u.scales.x.max != null && u.scales.y.min != null && u.scales.y.max != null;

  function draw(u: uPlot) {
    if (!hasScales(u)) return;
    const s = current();
    const ctx = u.ctx;
    const { left, top, width, height } = u.bbox;
    const dpr = devicePixelRatio || 1;
    const xPos = (x: number) => u.valToPos(x, "x", true);
    const yPos = (y: number) => u.valToPos(y, "y", true);
    const inX = (px: number) => px >= left - 1 && px <= left + width + 1;

    ctx.save();
    ctx.font = `bold ${10 * dpr}px ui-monospace, monospace`;
    ctx.textBaseline = "top";

    const vline = (x: number, color: string, dash: number[], label?: string, lineWidth = 1) => {
      const px = xPos(x);
      if (!inX(px)) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth * dpr;
      ctx.setLineDash(dash.map((d) => d * dpr));
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, top + height);
      ctx.stroke();
      if (label) {
        ctx.setLineDash([]);
        const w = ctx.measureText(label).width + 6 * dpr;
        ctx.fillStyle = color;
        ctx.fillRect(px - w / 2, top, w, 13 * dpr);
        ctx.fillStyle = "#111";
        ctx.textAlign = "center";
        ctx.fillText(label, px, top + 1.5 * dpr);
      }
    };

    if (s.actualTriggerX != null && s.actualTriggerX !== s.triggerX) {
      vline(s.actualTriggerX, COLORS.trigger, [2, 3]);
    }
    if (s.triggerX != null) vline(s.triggerX, COLORS.trigger, [6, 4], "T", 1);
    if (s.cursorA != null) vline(s.cursorA, COLORS.a, [], "A");
    if (s.cursorB != null) vline(s.cursorB, COLORS.b, [], "B");

    if (s.triggerLevel != null) {
      const raw = yPos(s.triggerLevel);
      const clamped = Math.max(top, Math.min(top + height, raw));
      ctx.strokeStyle = COLORS.trigger;
      ctx.lineWidth = 1 * dpr;
      ctx.setLineDash([6 * dpr, 4 * dpr]);
      if (raw === clamped) {
        ctx.beginPath();
        ctx.moveTo(left, raw);
        ctx.lineTo(left + width, raw);
        ctx.stroke();
      }
      // handle: triangle on the right edge pointing into the plot
      ctx.setLineDash([]);
      ctx.fillStyle = COLORS.trigger;
      const hx = left + width;
      const hs = 7 * dpr;
      ctx.beginPath();
      ctx.moveTo(hx, clamped);
      ctx.lineTo(hx - hs, clamped - hs);
      ctx.lineTo(hx - hs, clamped + hs);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function init(u: uPlot) {
    const over = u.over;

    const local = (e: MouseEvent) => {
      const r = over.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    };

    const hit = (x: number, y: number): DragTarget | null => {
      if (!hasScales(u)) return null;
      const s = model.state;
      const near = (v: number | null, axis: "x" | "y", p: number) =>
        v != null && Math.abs(u.valToPos(v, axis) - p) <= HIT_PX;
      if (near(s.cursorA, "x", x)) return "a";
      if (near(s.cursorB, "x", x)) return "b";
      // T flag at the top edge, or the line itself
      if (s.triggerX != null && near(s.triggerX, "x", x)) return "trigger";
      if (s.triggerLevel != null) {
        const py = Math.max(0, Math.min(u.bbox.height / (devicePixelRatio || 1), u.valToPos(s.triggerLevel, "y")));
        if (Math.abs(py - y) <= HIT_PX) return "level";
      }
      return null;
    };

    const valueFor = (target: DragTarget, x: number, y: number) =>
      target === "level" ? u.posToVal(y, "y") : u.posToVal(x, "x");

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const p = local(e);
      if (p.x < 0 || p.y < 0 || p.x > p.w || p.y > p.h) return;
      const target = hit(p.x, p.y);
      if (!target) return;
      // Capture phase on the root: keep uPlot's selection and the Waveform's pan
      // handler from also acting on this press.
      e.stopPropagation();
      e.preventDefault();
      drag = { target, value: valueFor(target, p.x, p.y) };
      const move = (ev: MouseEvent) => {
        if (!drag) return;
        const q = local(ev);
        const cx = Math.max(0, Math.min(q.w, q.x));
        const cy = Math.max(0, Math.min(q.h, q.y));
        drag.value = valueFor(drag.target, cx, cy);
        model.onDrag(drag.target, drag.value, false);
        u.redraw(false);
      };
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        if (drag) model.onDrag(drag.target, drag.value, true);
        drag = null;
        u.redraw(false);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    };

    const onHover = (e: MouseEvent) => {
      if (drag) return;
      const p = local(e);
      const t = hit(p.x, p.y);
      over.style.cursor = t === "level" ? "ns-resize" : t ? "ew-resize" : "";
    };

    u.root.addEventListener("mousedown", onDown, true);
    over.addEventListener("mousemove", onHover);
    cleanup = () => {
      u.root.removeEventListener("mousedown", onDown, true);
      over.removeEventListener("mousemove", onHover);
    };
  }

  return {
    hooks: {
      init: [init],
      draw: [draw],
      destroy: [() => { cleanup?.(); cleanup = null; drag = null; }],
    },
  };
}
