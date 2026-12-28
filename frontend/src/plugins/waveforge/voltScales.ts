import type uPlot from "uplot";
import type { MathState, VerticalState } from "./scopeTypes";

type Range = { min: number; max: number };

// In time mode each trace has its own volt scale: CH1 on "y", CH2 on "y2" and Math on "ym".

/** Volts from the bottom to the top of the plot: ten divisions around the channel's position. */
export function channelRange(v: Pick<VerticalState, "vDiv" | "position">): Range {
  return { min: (v.position - 5) * v.vDiv, max: (v.position + 5) * v.vDiv };
}

/** The channel that the volt axis and the cursors read: CH1, or CH2 when only that one is shown. */
export function axisChannel(ch1: VerticalState, ch2: VerticalState): "ch1" | "ch2" {
  return !ch1.enabled && ch2.enabled ? "ch2" : "ch1";
}

/** The scale of every trace. Math uses its source A's settings. */
export function voltScales(ch1: VerticalState, ch2: VerticalState, math: Pick<MathState, "sourceA">): Record<"y" | "y2" | "ym", Range> {
  return {
    y: channelRange(axisChannel(ch1, ch2) === "ch2" ? ch2 : ch1),
    y2: channelRange(ch2),
    ym: channelRange(math.sourceA === "ch2" ? ch2 : ch1),
  };
}

export function applyVoltScales(plot: uPlot, ch1: VerticalState, ch2: VerticalState, math: Pick<MathState, "sourceA">): void {
  for (const [key, range] of Object.entries(voltScales(ch1, ch2, math))) plot.setScale(key, range);
}

/** Zooms or pans "y" to yMin..yMax and the other scales by the same share, so the traces move together. */
export function setVerticalView(plot: uPlot, yMin: number, yMax: number): void {
  const { min: y0, max: y1 } = plot.scales.y;
  if (y0 != null && y1 != null && y1 !== y0) {
    for (const key of ["y2", "ym"]) {
      const s = plot.scales[key];
      if (s?.min == null || s.max == null) continue;
      const ratio = (s.max - s.min) / (y1 - y0);
      const min = s.min + (yMin - y0) * ratio;
      plot.setScale(key, { min, max: min + (yMax - yMin) * ratio });
    }
  }
  plot.setScale("y", { min: yMin, max: yMax });
}

/** The trigger level is in volts of its source, so it belongs on that channel's scale. */
export function triggerScale(source: string): "y" | "y2" {
  return source === "ch2" ? "y2" : "y";
}
