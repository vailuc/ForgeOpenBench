/**
 * The DSO tab of PocketForge: the Pokit's oscilloscope.
 *
 * This file only wires the parts together; each part lives in its own file:
 *
 *   useDsoSettings     the user's settings (mode, range, trigger, window …), saved in the browser
 *        │
 *        ▼
 *   useDsoCapture      talks to the Pokit: Run/Stop, receives each capture  ──►  values, meta
 *        │ (continuous samples)                                                     │
 *        ▼                                                                          ▼
 *   useRollPlayback    animates roll/sweep/"Draw" on the plot          this file: time axis, REL/GATE/SNR
 *                                                                                   │
 *   useScopeMarkers    draggable trigger level/position and cursors A/B  ◄──────────┤
 *   useScopeMeasurements + ScopeMeasurementsBar   Vpp, widths, rise time …  ◄───────┘
 *   ScopeControls      the settings grid and the toolbar (no logic of their own)
 *
 * Units: time on the plot is in milliseconds, values in volts or amps.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type uPlot from "uplot";
import { analyzePulses, refineTriggerIndex } from "./pulseMetrics";
import { PresenceFilter, assessPresence } from "./signalPresence";
import { FrameStateInset } from "./FrameStateInset";
import { JitterInset } from "./JitterInset";
import { ScopeMeasurementsBar } from "./ScopeMeasurements";
import { ScopeSettingsPanel, ScopeToolbar } from "./ScopeControls";
import { DsoCommand, MeterMode, dsoRangesForMode, formatSi, modeLabel, rangeOrLargest, unitForMode } from "./types";
import { usePokitModel } from "./pokitModel";
import { assessCaptureEvidence } from "./samplingValidity";
import { CAPTURES_VISIBLE, isTriggered, planDsoCapture, useDsoCapture } from "./useDsoCapture";
import { TRIGGER_POS_MAX, useDsoSettings } from "./useDsoSettings";
import { SampleRing, useRollPlayback } from "./useRollPlayback";
import { useScopeMarkers } from "./useScopeMarkers";
import { useScopeMeasurements } from "./useScopeMeasurements";
import { Waveform } from "./Waveform";
import { SCOPE_HINTS } from "./scopeHints";
import { useRunHotkey } from "./useRunHotkey";
import type { PluginBus } from "../types";
import { toast } from "../../shared/hooks/useToastStore";

const EMPTY: number[] = [];
/** Continuous playback buffer: ~4 s at 25.6 kHz. */
const RING_CAPACITY = 100_000;

interface NoiseCalibration { mean: number; stdDev: number; peakToPeak: number }

const isVoltageMode = (m: MeterMode) => m === MeterMode.DcVoltage || m === MeterMode.AcVoltage;

/** Pokit DSO tab: capture, display, measurements and export. */
export function OscilloscopeView({ isActive = false }: { bus?: PluginBus; isActive?: boolean }) {
  const [savedSettings, update] = useDsoSettings();
  const isVoltage = isVoltageMode(savedSettings.mode);
  // Range tables differ between the Pokit Pro and the Pokit Meter.
  const model = usePokitModel() ?? "pro";
  const rangeTable = useMemo(() => dsoRangesForMode(isVoltage ? MeterMode.DcVoltage : MeterMode.DcCurrent, model), [isVoltage, model]);
  // A saved range the connected model does not have (e.g. 400 V on a Pokit Meter): use its largest.
  const settings = useMemo(() => {
    const range = rangeOrLargest(rangeTable, savedSettings.range);
    return range === savedSettings.range ? savedSettings : { ...savedSettings, range };
  }, [savedSettings, rangeTable]);
  const { mode, range, command, triggerLevel, continuous, windowMs } = settings;
  const unit = unitForMode(mode);
  const rangeLimit = rangeTable.find((r) => r.value === range)?.max ?? Infinity;
  const triggered = isTriggered(command);

  // Shared by the capture (writes continuous samples) and the playback (reads them).
  // `useState(() => …)` creates it once and keeps the same object across renders.
  const [ring] = useState(() => new SampleRing(RING_CAPACITY));
  const capture = useDsoCapture({ isActive, settings, rangeTable, ring });
  useRunHotkey({ enabled: isActive, running: capture.running, canRun: capture.connected, start: capture.start, stop: capture.stop });
  const { running, meta, values, captureTrigger } = capture;

  // What the next capture will request (sample count fitted to the Pokit's limits),
  // and the sample rate: the Pokit's reported one, else the planned one.
  const plan = planDsoCapture(settings);
  const sampleRate = meta?.samplingRate ?? (plan.samples / (windowMs / 1000) || 1);

  const plotRef = useRef<uPlot | null>(null);
  // Floating-input null control for the direct-draw playback: the presence
  // effect below mutates it; the animation loop reads it once per frame.
  const [nullCtl] = useState(() => ({ masked: false, mean: 0 }));
  const { drawPhosphor } = useRollPlayback({
    plotRef, ring, running, continuous, displayMode: settings.displayMode, windowMs, sampleRate,
    samplesPerSweep: plan.samples, crawlDurationMs: settings.crawlDurationMs, values, nullCtl,
  });

  // ---- Time axis: t = 0 on the trigger point of a triggered one-shot capture ----
  const triggerIndex = useMemo(() => {
    if (!captureTrigger || continuous || values.length === 0) return 0;
    return refineTriggerIndex(values, captureTrigger.level, captureTrigger.rising, captureTrigger.sample);
  }, [captureTrigger, continuous, values]);
  const xs = useMemo(() => values.map((_, i) => ((i - triggerIndex) / sampleRate) * 1000), [values, sampleRate, triggerIndex]);

  // While a one-shot arrives the plot is limited to the capture length;
  // continuous mode keeps the last few captures.
  const displaySize = running ? plan.samples * CAPTURES_VISIBLE : 0;
  const displayValues = useMemo(
    () => (running && continuous && displaySize > 0 ? values.slice(-displaySize) : values),
    [values, running, continuous, displaySize],
  );
  const displayXs = useMemo(() => {
    if (displaySize === 0) return xs;
    const dt = 1000 / sampleRate;
    if (values.length <= displaySize) {
      const t0 = continuous ? 0 : triggerIndex * dt;
      return displayValues.map((_, i) => i * dt - t0);
    }
    const end = values.length * dt;
    return displayValues.map((_, i) => end - (displayValues.length - 1 - i) * dt);
  }, [displaySize, displayValues, sampleRate, values.length, xs, continuous, triggerIndex]);

  // ---- Noise tools ----
  // REL: show values relative to the mean at the moment REL was pressed.
  // GATE / SNR: hide noise, using the noise level measured with Calibrate.
  const [rel, setRel] = useState<number | null>(null);
  const [gateActive, setGateActive] = useState(false);
  const [snrActive, setSnrActive] = useState(false);
  const [snrSigma, setSnrSigma] = useState(2);
  const [noise, setNoise] = useState<NoiseCalibration | null>(null);
  const processed = useMemo(() => applyNoiseTools(displayValues, rel, gateActive ? noise : null, snrActive ? noise : null, snrSigma),
    [displayValues, rel, gateActive, snrActive, noise, snrSigma]);
  const toggleRel = () => setRel(rel !== null || displayValues.length === 0 ? null : mean(displayValues));
  const calibrate = () => {
    const src = displayValues.length > 0 ? displayValues : values;
    if (src.length < 2) return;
    const m = mean(src);
    setNoise({
      mean: m,
      stdDev: Math.sqrt(src.reduce((acc, v) => acc + (v - m) ** 2, 0) / src.length),
      peakToPeak: Math.max(...src) - Math.min(...src),
    });
    toast.success("Noise calibrated");
  };
  const toolsActive = rel !== null || gateActive || snrActive;

  // ---- Signal presence: logic mode's "No signal" ported to the DSO lane ----
  // Noise-only input confesses in the measurements bar and, with NULL on,
  // renders flat at its own mean instead of floating noise. The assessment
  // runs on the raw display frame so it is independent of REL/GATE/SNR and
  // of the render pipeline; masking never touches capture or export data.
  const [autoNull, setAutoNull] = useState(false);
  // RAW inset: the untransformed input witness, user-controlled and on by
  // default (chef's design — "we see the raw tips"). When NULL flattening
  // engages, the inset appears regardless of the toggle: hiding data without
  // witness is the original sin this rework exists to answer.
  const [rawActive, setRawActive] = useState(true);
  const [presenceFilter] = useState(() => new PresenceFilter());
  const assessment = useMemo(() => {
    if (displayValues.length < 2) return null;
    return assessPresence(displayValues, {
      rangeMax: Number.isFinite(rangeLimit) ? rangeLimit : undefined,
      frequencyHz: analyzePulses(displayValues, sampleRate).frequency,
      calibratedNoisePp: noise?.peakToPeak,
    });
  }, [displayValues, rangeLimit, sampleRate, noise]);
  const [nulling, setNulling] = useState(false);
  useEffect(() => {
    const isNulling = assessment !== null && presenceFilter.update(assessment.present);
    setNulling(isNulling);
    nullCtl.masked = isNulling && autoNull;
    nullCtl.mean = displayValues.length > 0 ? mean(displayValues) : 0;
  }, [assessment, presenceFilter, autoNull, displayValues, nullCtl]);
  const flatValues = useMemo(() => {
    if (!nulling || !autoNull || displayValues.length === 0) return null;
    const m = mean(displayValues);
    return displayValues.map(() => m);
  }, [nulling, autoNull, displayValues]);

  // ---- What the plot shows (roll/sweep/Draw animate the plot directly) ----
  const blankPlot = running && (continuous || settings.crawlDurationMs > 0);
  const plotXs = blankPlot ? EMPTY : running ? displayXs : xs;
  const rawPlotYs = blankPlot ? EMPTY : running || toolsActive ? processed : values;
  // Direct-draw playback owns the plot while blankPlot is true; React must not
  // hand Waveform a non-empty y-series beside the deliberately empty x-series.
  const plotYs = blankPlot ? EMPTY : flatValues ?? rawPlotYs;

  // Fixed Y window: ±(selected range), widened if the device auto-ranged higher.
  const metaRangeMax = meta && isVoltageMode(meta.mode) === isVoltage ? rangeTable.find((r) => r.value === meta.range)?.max : undefined;
  const yFixedMax = Math.max(Number.isFinite(rangeLimit) ? rangeLimit : 0, metaRangeMax ?? 0);
  const yRange = useMemo<[number, number] | null>(
    () => (!settings.yAuto && yFixedMax > 0 ? [-yFixedMax, yFixedMax] : null),
    [settings.yAuto, yFixedMax],
  );
  const isClipping = useMemo(
    () => Number.isFinite(rangeLimit) && values.some((v) => Math.abs(v) >= rangeLimit * 0.98),
    [values, rangeLimit],
  );

  // ---- Markers and measurements ----
  const setTriggerLevel = useCallback((level: number) => update({ triggerLevel: level }), [update]);
  const setTriggerPos = useCallback((pos: number) => update({ triggerPos: pos }), [update]);
  const setCursorsOn = useCallback((on: boolean) => update({ cursorsOn: on }), [update]);
  const markers = useScopeMarkers({
    plotRef, xs, running, triggered,
    showTriggerPosition: triggered && !continuous,
    triggerLevel, triggerPos: settings.triggerPos, maxTriggerPos: TRIGGER_POS_MAX,
    hasTriggerPoint: captureTrigger !== null && !continuous,
    rangeLimit, plotOffset: rel ?? 0, cursorsOn: settings.cursorsOn,
    onTriggerLevel: setTriggerLevel, onTriggerPos: setTriggerPos, onCursorsOn: setCursorsOn,
  });
  // One-shot: the capture on screen, gated to A–B with cursors on.
  // Continuous: the last complete capture, never across the join of two.
  // Measurements ALWAYS run on the un-flattened samples (Seb's falsification,
  // PR40 review: the nulled trace read Vpp=0 on a real 150mV dip). NULL is a
  // display transform only; the measurement path never sees it.
  const measurementXs = continuous ? EMPTY : plotXs.length ? plotXs : xs;
  const measurementYs = continuous ? capture.lastCapture : rawPlotYs.length ? rawPlotYs : values;
  const measured = useScopeMeasurements(
    measurementXs,
    measurementYs,
    sampleRate,
    continuous ? null : markers.cursors,
  );

  // Sampling validity is a field of independent evidence channels, not one
  // oracle verdict: frame-state structure, frequency lock, edge limits, and
  // the fixed-rate alias comb all remain visible separately.
  const samplingEvidence = useMemo(
    () => assessCaptureEvidence(measurementYs, sampleRate, measured.pulse, { inputPresent: assessment?.present }),
    [measurementYs, measured.pulse, sampleRate, assessment?.present],
  );
  const aliasLaneTitle = samplingEvidence.aliasLanes.length
    ? `At ${formatSi(sampleRate, "Hz")}, the frequency estimate is consistent with these in-band lanes:\n${samplingEvidence.aliasLanes.slice(0, 8).map((lane) => `• ${formatSi(lane.frequencyHz, "Hz")} (${lane.family} ${lane.order})`).join("\n")}${samplingEvidence.aliasLanes.length > 8 ? `\n• … ${samplingEvidence.aliasLanes.length - 8} more` : ""}`
    : "";

  // ---- Save / export ----
  const payload = () => ({
    plugin: "pocketforge", type: "dso", timestamp: Date.now(),
    name: `Scope ${isVoltage ? "Voltage" : "Current"} ${new Date().toLocaleTimeString()}`,
    xs, ys: values, unit, mode: modeLabel(mode), range, sampleRate, numSamples: plan.samples,
  });
  const savingRef = useRef(false);
  const save = async () => {
    if (savingRef.current || !values.length) return;
    savingRef.current = true;
    const p = payload();
    try {
      const resp = await fetch("/api/v1/capture", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      toast.success(`Saved to server: ${p.name}`);
    } catch {
      localStorage.setItem(`fob_dso_${Date.now()}`, JSON.stringify(p));
      toast.success("Saved locally");
    } finally {
      savingRef.current = false;
    }
  };
  const exportCsv = () => {
    const rows = values.map((v, i) => `${xs[i].toFixed(6)},${v.toExponential(6)}`);
    download(["time_ms,value", ...rows].join("\n"), `scope_${Date.now()}.csv`, "text/csv");
  };
  const exportJson = () => download(JSON.stringify(payload()), `scope_${Date.now()}.json`, "application/json");

  const samplesNote = continuous ? ` (auto: ${plan.samples})` : plan.reduced ? ` (${plan.samples} fit in this window)` : "";
  const triggerPositionNote = capture.extendedSupport === false ? "not supported by this Pokit"
    : !triggered || continuous ? "triggered one-shot" : null;

  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <div className="flex-1 min-h-0 relative">
        <Waveform
          xs={plotXs}
          ys={plotYs}
          xLabel="Time (ms)"
          yLabel={rel !== null ? `Δ${unit}` : unit}
          windowSize={running && !continuous ? displaySize : undefined}
          onPlotReady={(plot) => { plotRef.current = plot; }}
          onPlotDestroy={() => { plotRef.current = null; }}
          drawHistory={settings.displayMode === "sweep" ? drawPhosphor : undefined}
          yRange={yRange}
          plugins={markers.plugins}
        />
        {(rawActive || flatValues !== null) && displayValues.length > 1 && (
          <JitterInset xs={displayXs} ys={displayValues} unit={unit} />
        )}
        {measurementYs.length > 1 && (
          <FrameStateInset analysis={samplingEvidence.frameStates} aliasLanes={samplingEvidence.aliasLanes} />
        )}
        {running && values.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center bg-fob-bg/80 text-fob-text-dim text-sm pointer-events-none">
            {triggered
              ? `Armed: waiting for a ${command === DsoCommand.RisingEdgeTrigger ? "rising" : "falling"} edge through ${formatSi(triggerLevel, unit)}…`
              : "Acquiring data..."}
          </div>
        )}
      </div>

      {values.length > 0 && (
        <ScopeMeasurementsBar m={measured} unit={unit} sampleRate={sampleRate}>
          {assessment && (
            <span
              className="inline-flex items-center gap-1.5 rounded bg-fob-border/40 px-2 py-0.5 text-[10px] font-medium text-fob-text-dim"
              title="Input witness — always on, never a verdict. The raw input span, and whether the frame reads as signal or as floating-input noise. Measurements always use the raw samples; NULL only affects the display."
            >
              <span className={`inline-block h-1.5 w-1.5 rounded-full ${nulling ? "bg-fob-orange" : "bg-fob-green"}`} />
              {nulling
                ? `input floating? ${formatSi(assessment.span, unit)}pp${autoNull ? " — nulled" : ""}`
                : `input ${formatSi(assessment.span, unit)}pp`}
            </span>
          )}
          {isClipping && <span className="inline-flex items-center rounded bg-fob-red/60 px-2 py-0.5 text-[10px] font-medium text-fob-red">Clipping</span>}
          {samplingEvidence.shapeHint && (
            <span
              className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-medium ${
                samplingEvidence.shapeSeverity === "unfaithful" ? "bg-fob-red/40 text-fob-red" : "bg-fob-orange/30 text-fob-orange"
              }`}
              title={Number.isFinite(samplingEvidence.samplesPerPeriod)
                ? `${samplingEvidence.samplesPerPeriod.toFixed(1)} samples per period at ${formatSi(sampleRate, "Hz")} (${samplingEvidence.frequencySource} frequency evidence)`
                : `no frequency lock; frame-state hold/transition evidence at ${formatSi(sampleRate, "Hz")}`}
            >
              {samplingEvidence.shapeHint}
            </span>
          )}
          {samplingEvidence.edgeLimited && (
            <span
              className="inline-flex items-center rounded bg-fob-border/40 px-2 py-0.5 text-[10px] font-medium text-fob-text-dim"
              title="At least one edge completes inside one sample interval. Frequency and hold structure can still be valid, but rise/fall time is an upper bound rather than a measurement."
            >
              edges faster than rate
            </span>
          )}
          {samplingEvidence.frequencyIdentity === "ambiguous" && (
            <span
              className="inline-flex items-center rounded bg-fob-blue/20 px-2 py-0.5 text-[10px] font-medium text-fob-blue"
              title={aliasLaneTitle}
            >
              frequency ambiguous — {samplingEvidence.aliasLanes.length} lanes
            </span>
          )}
          {noise && <span className="inline-flex items-center rounded bg-fob-border/40 px-2 py-0.5 text-[10px] font-medium text-fob-text-dim">Noise: {formatSi(noise.peakToPeak, unit)} pp</span>}
        </ScopeMeasurementsBar>
      )}

      <ScopeSettingsPanel
        settings={settings} update={update} unit={unit}
        rangeOptions={rangeTable.map((r) => ({ value: r.value, label: r.label }))}
        levelStep={markers.levelStep} triggerPositionNote={triggerPositionNote} samplesNote={samplesNote}
      />

      <ScopeToolbar
        settings={settings} update={update}
        yFixedLabel={yFixedMax > 0 ? `Y ±${formatSi(yFixedMax, unit)}` : "Y Fixed"}
        running={running} connected={capture.connected} hasData={values.length > 0} triggered={triggered}
        onRun={capture.start} onStop={capture.stop}
        cursorsOn={settings.cursorsOn} onToggleCursors={markers.toggleCursors}
        noise={{
          relActive: rel !== null, gateActive, snrActive, calibrated: noise !== null,
          autoNullActive: autoNull,
          rawActive,
          toggleRel, toggleGate: () => setGateActive((g) => !g), toggleSnr: () => setSnrActive((v) => !v),
          toggleAutoNull: () => setAutoNull((v) => !v),
          toggleRaw: () => setRawActive((v) => !v),
        }}
        onSave={save} onCsv={exportCsv} onJson={exportJson}
      />

      {snrActive && (
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-fob-text-dim">SNR σ:</span>
          <input type="range" min={1} max={5} step={0.5} value={snrSigma} onChange={(e) => setSnrSigma(Number(e.target.value))} className="flex-1 accent-fob-orange" />
          <span className="text-[10px] text-fob-text-dim w-6">{snrSigma}σ</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <button onClick={calibrate} disabled={!values.length} title={SCOPE_HINTS.calibrate} className="px-2 py-1 rounded bg-fob-surface border border-fob-border text-fob-text text-[10px] disabled:opacity-40">Calibrate</button>
        {noise && (
          <span className="text-[10px] text-fob-text-dim">
            {formatSi(noise.mean, unit)} ± {formatSi(noise.stdDev, unit)} | {formatSi(noise.peakToPeak, unit)} pp
          </span>
        )}
      </div>

      {meta && (
        <p className="text-[10px] text-fob-text-dim">
          Rate: {formatSi(meta.samplingRate, "Hz")} · {meta.numberOfSamples} samples
          {continuous && running && capture.updateRate !== null && ` · ${capture.updateRate.toFixed(1)} updates/s`}
          {meta.range !== range && (
            <span className="text-fob-orange ml-1">· Device range: {rangeTable.find((r) => r.value === meta.range)?.label ?? meta.range}</span>
          )}
        </p>
      )}
    </div>
  );
}

function mean(v: readonly number[]): number {
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/**
 * REL subtracts a fixed offset. The noise gate flattens samples within 2σ of
 * the mean (or of 0 with REL); the SNR gate zeroes samples within `sigma`·σ.
 */
function applyNoiseTools(
  values: number[], rel: number | null, gate: NoiseCalibration | null, snr: NoiseCalibration | null, sigma: number,
): number[] {
  let out = rel === null ? values : values.map((v) => v - rel);
  if (gate && out.length >= 2) {
    const threshold = gate.stdDev * 2;
    const center = rel === null ? mean(out) : 0;
    out = out.map((v) => (Math.abs(v - center) < threshold ? center : v));
  }
  if (snr && out.length >= 2) {
    const threshold = snr.stdDev * sigma;
    out = out.map((v) => (Math.abs(v) < threshold ? 0 : v));
  }
  return out;
}

function download(data: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  toast.success(`${filename.endsWith(".csv") ? "CSV" : "JSON"} downloaded`);
}
