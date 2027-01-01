import { formatSDiv, formatSeconds, formatVDiv } from "./scopeConstants";
import type { TriggerState, VerticalState } from "./scopeTypes";

/* Every setting needed to read the trace, on one line under it, so a screenshot carries them too. */

interface Props {
  ch1: VerticalState;
  ch2: VerticalState;
  sDiv: number;
  delayS: number;
  sampleRateLabel: string;
  trigger: TriggerState;
  running: boolean;
}

const CHANNEL_COLOR = { ch1: "#F59E0B", ch2: "#60A5FA" };
const SLOPE = { rise: "↑", fall: "↓", both: "↕" };
const SOURCE = { ch1: "1", ch2: "2", ext: "Ext", acline: "Line" };
const MODE = { smart: "Smart", auto: "Auto", normal: "Normal", single: "Single" }; // as in the toolbar

function formatVolts(v: number): string {
  return Math.abs(v) < 1 ? `${+(v * 1e3).toFixed(1)}mV` : `${v.toFixed(2)}V`;
}

function Channel({ id, state }: { id: "ch1" | "ch2"; state: VerticalState }) {
  const color = state.enabled ? CHANNEL_COLOR[id] : undefined;
  return (
    <span
      className={`flex items-center gap-1.5 rounded border px-1.5 ${state.enabled ? "" : "opacity-40"}`}
      style={{ borderColor: color }}
      data-channel={id}
    >
      <span className="font-bold" style={{ color }}>{id === "ch1" ? "1" : "2"}</span>
      <span>{formatVDiv(state.vDiv)}</span>
      <span>{state.coupling.toUpperCase()}</span>
      <span>{state.probe}X</span>
    </span>
  );
}

export function ScopeStatusBar({ ch1, ch2, sDiv, delayS, sampleRateLabel, trigger, running }: Props) {
  return (
    <div
      role="group"
      aria-label="Scope settings"
      className="flex items-center gap-3 shrink-0 rounded border border-fob-border bg-fob-surface px-2 py-0.5 font-mono text-[11px] whitespace-nowrap overflow-hidden"
    >
      <Channel id="ch1" state={ch1} />
      <Channel id="ch2" state={ch2} />
      <span><b>H</b> {formatSDiv(sDiv)} {sampleRateLabel}</span>
      <span><b>D</b> {formatSeconds(delayS)}</span>
      <span><b>T</b> {SOURCE[trigger.source]} {SLOPE[trigger.slope]} {formatVolts(trigger.level)} {MODE[trigger.mode]}</span>
      <span className={`ml-auto font-bold ${running ? "text-green-400" : "text-red-400"}`}>{running ? "RUN" : "STOP"}</span>
    </div>
  );
}
