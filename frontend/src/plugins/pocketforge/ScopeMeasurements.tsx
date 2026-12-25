import type { ReactNode } from "react";
import { formatSi } from "./types";
import type { ScopeMeasurements } from "./useScopeMeasurements";
import { MARKER_COLORS } from "./scopeOverlay";
import { SCOPE_HINTS as H } from "./scopeHints";

const dash = (v: number, unit: string) => (Number.isFinite(v) ? formatSi(v, unit) : "—");

/** Measurement read-out for the Pokit scope: levels, pulse timing and cursors. */
export function ScopeMeasurementsBar({ m, unit, sampleRate, children }: {
  m: ScopeMeasurements;
  unit: string;
  sampleRate: number;
  /** Extra badges shown after the level metrics (e.g. clipping). */
  children?: ReactNode;
}) {
  const { basic, pulse, cursors } = m;
  const edge = (v: number, atLimit: boolean) =>
    !pulse.hasEdges ? "—" : atLimit ? `< ${formatSi(1 / sampleRate, "s", 2)}` : dash(v, "s");
  const dt = cursors ? (cursors.b - cursors.a) / 1000 : NaN;

  return (
    <div className="flex flex-col gap-1 rounded bg-fob-surface border border-fob-border p-2">
      <div className="flex flex-wrap gap-2">
        {m.gated && <span title={H.gated} className="self-center text-[9px] font-bold uppercase tracking-wider text-fob-orange">A–B</span>}
        <MetricPill label="Vpp" title={H.vpp} value={dash(basic.peakToPeak, unit)} />
        <MetricPill label="Min" title={H.min} value={dash(basic.min, unit)} />
        <MetricPill label="Max" title={H.max} value={dash(basic.max, unit)} />
        <MetricPill label="Mean" title={H.mean} value={dash(basic.mean, unit)} />
        <MetricPill label="RMS" title={H.rms} value={dash(basic.rms, unit)} />
        {pulse.hasEdges && <MetricPill label="Top" value={dash(pulse.top, unit)} title={H.top} />}
        {pulse.hasEdges && <MetricPill label="Base" value={dash(pulse.base, unit)} title={H.base} />}
        {children}
      </div>
      <div className="flex flex-wrap gap-2">
        <MetricPill label="+Width" value={dash(pulse.positiveWidth, "s")} title={H.positiveWidth} />
        <MetricPill label="−Width" value={dash(pulse.negativeWidth, "s")} title={H.negativeWidth} />
        <MetricPill label="Rise" value={edge(pulse.riseTime, pulse.riseAtLimit)} title={H.rise} />
        <MetricPill label="Fall" value={edge(pulse.fallTime, pulse.fallAtLimit)} title={H.fall} />
        {/* Frequency only from real edges: zero-crossings of noise are meaningless. */}
        <MetricPill label="Freq" title={H.frequency} value={dash(pulse.frequency, "Hz")} />
        <MetricPill label="Period" title={H.period} value={dash(pulse.period, "s")} />
        <MetricPill label="Duty" title={H.duty} value={Number.isFinite(pulse.duty) ? `${(pulse.duty * 100).toFixed(1)}%` : "—"} />
        <MetricPill label="Edges" title={H.edges} value={pulse.hasEdges ? `↑${pulse.rising.length} ↓${pulse.falling.length}` : "—"} />
      </div>
      {cursors && (
        <div className="flex flex-wrap gap-2">
          <MetricPill label="A" title={H.cursorA} value={`${formatSi(cursors.a / 1000, "s")} · ${dash(cursors.va, unit)}`} color={MARKER_COLORS.a} />
          <MetricPill label="B" title={H.cursorB} value={`${formatSi(cursors.b / 1000, "s")} · ${dash(cursors.vb, unit)}`} color={MARKER_COLORS.b} />
          <MetricPill label="Δt" title={H.deltaT} value={dash(dt, "s")} />
          <MetricPill label="1/Δt" title={H.inverseDeltaT} value={dt !== 0 ? dash(1 / Math.abs(dt), "Hz") : "—"} />
          <MetricPill label="ΔV" title={H.deltaV} value={dash(cursors.vb - cursors.va, unit)} />
        </div>
      )}
    </div>
  );
}

export function MetricPill({ label, value, title, color }: {
  label: string;
  value: string;
  title?: string;
  /** Label colour (CSS colour); defaults to the dim text colour. */
  color?: string;
}) {
  return (
    <div className="rounded bg-fob-bg px-2 py-0.5" title={title}>
      <span className={`text-[9px] uppercase tracking-wider ${color ? "" : "text-fob-text-dim"}`} style={color ? { color } : undefined}>{label}</span>
      <span className="ml-1 font-mono text-xs text-fob-text">{value}</span>
    </div>
  );
}
