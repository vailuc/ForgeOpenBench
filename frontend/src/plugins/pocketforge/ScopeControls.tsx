/**
 * The scope's controls. These components only display the settings and report
 * changes through `update({ … })`; all behaviour lives in the hooks used by
 * OscilloscopeView.
 */
import type { ReactNode } from "react";
import { DSO_SAMPLE_OPTIONS } from "./dsoLimits";
import { DsoCommand, MeterMode } from "./types";
import { CAPTURE_GAP_OPTIONS, TRIGGER_POS_MAX, type DsoViewSettings } from "./useDsoSettings";

const MODES = [
  { value: MeterMode.DcVoltage, label: "DC Voltage" },
  { value: MeterMode.AcVoltage, label: "AC Voltage" },
  { value: MeterMode.DcCurrent, label: "DC Current" },
  { value: MeterMode.AcCurrent, label: "AC Current" },
];

const WINDOWS = [
  { value: 0.1, label: "100 µs" }, { value: 0.2, label: "200 µs" }, { value: 0.5, label: "500 µs" },
  { value: 1, label: "1 ms" }, { value: 2, label: "2 ms" }, { value: 5, label: "5 ms" },
  { value: 10, label: "10 ms" }, { value: 20, label: "20 ms" }, { value: 50, label: "50 ms" },
  { value: 100, label: "100 ms" }, { value: 200, label: "200 ms" },
];

type Update = (patch: Partial<DsoViewSettings>) => void;

const SELECT = "bg-fob-surface border border-fob-border rounded px-1 py-0.5 text-fob-text";
const toggleClass = (on: boolean, shape = "rounded") =>
  `px-2 py-1 ${shape} text-[10px] font-bold disabled:opacity-40 ${on ? "bg-fob-orange text-fob-accent-text" : "bg-fob-surface border border-fob-border text-fob-text"}`;
const PLAIN = "px-2 py-1 rounded bg-fob-surface border border-fob-border text-fob-text text-[10px] disabled:opacity-40";

function Field({ label, title, children }: { label: ReactNode; title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1" title={title}>
      <label className="text-fob-text-dim">{label}</label>
      {children}
    </div>
  );
}

/** Acquisition settings: mode, range, trigger, window and samples. */
export function ScopeSettingsPanel({ settings: s, update, unit, rangeOptions, levelStep, triggerPositionNote, samplesNote }: {
  settings: DsoViewSettings;
  update: Update;
  unit: string;
  rangeOptions: { value: number; label: string }[];
  levelStep: number;
  /** Why the trigger position is unavailable, if it is. */
  triggerPositionNote: string | null;
  /** Shown after "Samples", e.g. how many fit in the window. */
  samplesNote: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 text-[10px]">
      <Field label="Mode">
        <select className={SELECT} value={s.mode} onChange={(e) => update({ mode: Number(e.target.value) as MeterMode })}>
          {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Range">
        <select className={SELECT} value={s.range} onChange={(e) => update({ range: Number(e.target.value) })}>
          {rangeOptions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </Field>
      <Field label="Trigger">
        <select className={SELECT} value={s.command} onChange={(e) => update({ command: Number(e.target.value) as DsoCommand })}>
          <option value={DsoCommand.FreeRunning}>Free running</option>
          <option value={DsoCommand.RisingEdgeTrigger}>Rising edge</option>
          <option value={DsoCommand.FallingEdgeTrigger}>Falling edge</option>
        </select>
      </Field>
      <Field label={`Trigger level (${unit})`} title="You can also drag the triangle on the plot's right edge.">
        <input type="number" step={levelStep} value={s.triggerLevel} className={SELECT}
          onChange={(e) => update({ triggerLevel: Number(e.target.value) })} />
      </Field>
      <Field
        label={`Trigger position${triggerPositionNote ? ` (${triggerPositionNote})` : ""}`}
        title="Where the trigger point sits in a triggered capture; the part before it is pre-trigger. You can also drag the T marker on the plot."
      >
        <div className="flex items-center gap-1.5">
          <input type="range" min={0} max={TRIGGER_POS_MAX} step={0.05} value={s.triggerPos}
            onChange={(e) => update({ triggerPos: Number(e.target.value) })}
            disabled={triggerPositionNote !== null} className="flex-1 accent-fob-orange disabled:opacity-40" />
          <span className="w-8 text-right font-mono text-fob-text">{Math.round(s.triggerPos * 100)}%</span>
        </div>
      </Field>
      <Field label="Window">
        <select className={SELECT} value={s.windowMs} onChange={(e) => update({ windowMs: Number(e.target.value) })}>
          {WINDOWS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
        </select>
      </Field>
      <Field
        label={`Samples${samplesNote}`}
        title="The Pokit Pro takes up to 2048 samples per capture and samples at up to 1 MHz, so short windows hold fewer samples."
      >
        <select className={SELECT} value={s.numSamples} disabled={s.continuous}
          onChange={(e) => update({ numSamples: Number(e.target.value) })}>
          {DSO_SAMPLE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Field>
    </div>
  );
}

export interface NoiseTools {
  relActive: boolean;
  gateActive: boolean;
  snrActive: boolean;
  /** AUTO-NULL flattens floating-input noise when no signal is present. On by default. */
  autoNullActive: boolean;
  /** GATE and SNR need a noise calibration first. */
  calibrated: boolean;
  toggleRel: () => void;
  toggleGate: () => void;
  toggleSnr: () => void;
  toggleAutoNull: () => void;
}

/** Run/Stop, display options, analysis toggles and export. */
export function ScopeToolbar({ settings: s, update, yFixedLabel, running, connected, hasData, triggered,
  onRun, onStop, cursorsOn, onToggleCursors, noise, onSave, onCsv, onJson }: {
  settings: DsoViewSettings;
  update: Update;
  yFixedLabel: string;
  running: boolean;
  connected: boolean;
  hasData: boolean;
  triggered: boolean;
  onRun: () => void;
  onStop: () => void;
  cursorsOn: boolean;
  onToggleCursors: () => void;
  noise: NoiseTools;
  onSave: () => void;
  onCsv: () => void;
  onJson: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button onClick={() => update({ continuous: !s.continuous })} className={toggleClass(s.continuous)}>
        {s.continuous ? "Continuous" : "One-shot"}
      </button>
      {s.continuous ? (
        <div className="flex items-center gap-1.5" title="Pause between captures in continuous mode. Lower = more updates per second; each capture still takes ~0.3 s or more over Bluetooth.">
          <span className="text-[10px] text-fob-text-dim">Gap</span>
          <select className={`${SELECT} text-[10px]`} value={s.captureGapMs} onChange={(e) => update({ captureGapMs: Number(e.target.value) })}>
            {CAPTURE_GAP_OPTIONS.map((ms) => <option key={ms} value={ms}>{ms === 0 ? "0 ms (fastest)" : `${ms} ms`}</option>)}
          </select>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-fob-text-dim">Draw</span>
          <input type="range" min={0} max={2000} step={100} value={s.crawlDurationMs}
            onChange={(e) => update({ crawlDurationMs: Number(e.target.value) })} className="w-20 accent-fob-orange" />
          <span className="text-[10px] text-fob-text-dim w-10">{s.crawlDurationMs === 0 ? "Fast" : `${(s.crawlDurationMs / 1000).toFixed(1)}s`}</span>
        </div>
      )}
      <div className="flex gap-0.5">
        <button onClick={() => update({ displayMode: "roll" })} className={toggleClass(s.displayMode === "roll", "rounded-l")}>Roll</button>
        <button onClick={() => update({ displayMode: "sweep" })} className={toggleClass(s.displayMode === "sweep", "rounded-r")}>Sweep</button>
      </div>
      {s.displayMode === "sweep" && (
        <div className="flex gap-0.5">
          {/* Shortcuts for the Trigger setting. */}
          <button title="Free running (no trigger)" onClick={() => update({ command: DsoCommand.FreeRunning })}
            className={toggleClass(!triggered, "rounded-l")}>Free</button>
          <button title="Trigger on an edge (rising unless falling is selected)"
            onClick={() => { if (!triggered) update({ command: DsoCommand.RisingEdgeTrigger }); }}
            className={toggleClass(triggered, "rounded-r")}>Trig</button>
        </div>
      )}
      <div className="flex gap-0.5" title="Y axis: Auto rescales to the signal; Fixed holds it at ± the selected range">
        <button onClick={() => update({ yAuto: true })} className={toggleClass(s.yAuto, "rounded-l")}>Y Auto</button>
        <button onClick={() => update({ yAuto: false })} className={toggleClass(!s.yAuto, "rounded-r")}>{yFixedLabel}</button>
      </div>
      <button onClick={onToggleCursors} disabled={!hasData} className={toggleClass(cursorsOn)}
        title="Two time cursors (A, B): drag them on the plot. Measurements then cover A–B.">
        {cursorsOn ? "CURSORS ON" : "CURSORS"}
      </button>
      <button onClick={noise.toggleRel} disabled={!hasData} className={toggleClass(noise.relActive)}>{noise.relActive ? "REL ON" : "REL"}</button>
      <button onClick={noise.toggleGate} disabled={!noise.calibrated} className={toggleClass(noise.gateActive)}>{noise.gateActive ? "GATE ON" : "GATE"}</button>
      <button onClick={noise.toggleSnr} disabled={!noise.calibrated} className={toggleClass(noise.snrActive)}>{noise.snrActive ? "SNR ON" : "SNR"}</button>
      <button onClick={noise.toggleAutoNull} className={toggleClass(noise.autoNullActive)}
        title="Flatten floating-input noise when no signal is present. The raw capture is never altered.">
        {noise.autoNullActive ? "NULL ON" : "NULL"}
      </button>
      {running ? (
        <button onClick={onStop} className="px-3 py-1 rounded bg-fob-red text-fob-text text-[10px] font-bold">Stop</button>
      ) : (
        <button onClick={onRun} disabled={!connected} className="px-3 py-1 rounded bg-fob-green text-fob-accent-text text-[10px] font-bold disabled:opacity-40">Run</button>
      )}
      <button onClick={onSave} disabled={!hasData} className={PLAIN}>Save</button>
      <button onClick={onCsv} disabled={!hasData} className={PLAIN}>CSV</button>
      <button onClick={onJson} disabled={!hasData} className={PLAIN}>JSON</button>
    </div>
  );
}
