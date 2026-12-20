import { useCallback, useEffect, useRef, useState } from "react";
import type { BleTransport } from "./BleTransport";
import type { BridgeTransport } from "./BridgeTransport";
import { CaptureTracker } from "./captureTracker";
import { DsoCaptureBuffer, DsoService, isSettingsRejected } from "./DsoService";
import { planCapture } from "./dsoLimits";
import {
  getSharedMeterBusy, getSharedMetaUnsub, getSharedSampleUnsub, getSharedTransport,
  setSharedMetaUnsub, setSharedSampleUnsub,
} from "./sharedTransport";
import { StatusService } from "./StatusService";
import { DsoCommand, DsoStatus, formatSi, getSwitchPosition, unitForMode, type DsoMetadata, type RangeOption } from "./types";
import type { SampleRing } from "./useRollPlayback";
import type { DsoViewSettings } from "./useDsoSettings";
import { StatusServiceUuids } from "./uuids";
import { globalBus } from "../../core/global_bus";
import { useSettingsStore } from "../../core/settings_store";
import { toast } from "../../shared/hooks/useToastStore";

type Transport = BleTransport | BridgeTransport;

/** Continuous mode samples at this rate (window × rate samples per capture). */
export const CONTINUOUS_RATE = 25600;
/** Continuous mode keeps this many captures for the roll display. */
export const CAPTURES_VISIBLE = 10;
/** If samples stop arriving after Done, finish the capture after this long. */
const COMPLETION_TIMEOUT_MS = 1500;
/** Continuous buffer: generous "expected" count so it never reports complete. */
const STREAM_BUFFER_EXPECTED = 10000;

/** What the next capture will request, fitted to the Pokit's limits. */
export function planDsoCapture(s: Pick<DsoViewSettings, "continuous" | "windowMs" | "numSamples">) {
  const samples = s.continuous ? Math.max(64, Math.round((s.windowMs * CONTINUOUS_RATE) / 1000)) : s.numSamples;
  return planCapture(samples, s.windowMs * 1000);
}

export const isTriggered = (c: DsoCommand) =>
  c === DsoCommand.RisingEdgeTrigger || c === DsoCommand.FallingEdgeTrigger;

/** Trigger point of the capture on screen, as reported by the Pokit. */
export interface CaptureTrigger { sample: number; level: number; rising: boolean }

interface LastRequest {
  triggerSample?: number;
  level: number;
  rising: boolean;
  mode: DsoViewSettings["mode"];
  range: number;
  windowUs: number;
  samples: number;
}

export interface DsoCapture {
  connected: boolean;
  running: boolean;
  meta: DsoMetadata | null;
  /** One-shot: the capture (growing while it arrives). Continuous: the recent stream. */
  values: number[];
  /** Continuous: the last complete capture (for measurements). */
  lastCapture: number[];
  captureTrigger: CaptureTrigger | null;
  /** Whether the Pokit accepts a trigger position; null = not known yet. */
  extendedSupport: boolean | null;
  /** Continuous: achieved captures per second. */
  updateRate: number | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Pokit DSO acquisition: everything between the Run/Stop buttons and the
 * Bluetooth link. It
 *  - follows the shared Bluetooth connection (made on any PocketForge tab),
 *  - starts and stops captures,
 *  - receives the capture's metadata and samples,
 *  - in continuous mode, starts the next capture once one is complete.
 *
 * One capture, step by step:
 *  1. `startCapture` subscribes to the metadata and sample notifications and
 *     writes the settings; the Pokit captures (or waits for its trigger).
 *  2. The Pokit sends metadata with status "Done" (`handleMetadata`)...
 *  3. ...then the samples, in chunks of up to 88 (`handleSamples`).
 *  4. When all samples are in, `onCaptureComplete` runs: one-shot stops,
 *     continuous waits the Gap and goes back to 1 (reusing the subscriptions).
 *
 * Settings are read when each capture starts, so a change applies to the
 * next capture without Stop/Run.
 *
 * React terms used here: *state* (`useState`) is data the screen shows;
 * changing it redraws the component. A *ref* (`useRef`) is a box whose
 * `.current` can change without redrawing; Bluetooth callbacks live longer
 * than one render, so they read and write refs to always see current values.
 * An *effect* (`useEffect`) runs after rendering, to start timers or sync
 * with things outside React; the function it returns cleans up.
 */
export function useDsoCapture({ isActive, settings, rangeTable, ring }: {
  isActive: boolean;
  settings: DsoViewSettings;
  rangeTable: RangeOption[];
  /** Receives continuous-mode samples for the roll/sweep playback. */
  ring: SampleRing;
}): DsoCapture {
  // ---- Shown on screen (state) ----
  const [connected, setConnected] = useState(false);
  const [running, setRunning] = useState(false);
  const [meta, setMeta] = useState<DsoMetadata | null>(null);
  const [values, setValues] = useState<number[]>([]);
  const [lastCapture, setLastCapture] = useState<number[]>([]);
  const [captureTrigger, setCaptureTrigger] = useState<CaptureTrigger | null>(null);
  const [extendedSupport, setExtendedSupport] = useState<boolean | null>(null);
  const [updateRate, setUpdateRate] = useState<number | null>(null);

  // ---- Read by the long-lived Bluetooth callbacks (refs) ----
  // Latest settings and range table, copied after every render.
  const settingsRef = useRef(settings);
  const rangeTableRef = useRef(rangeTable);
  useEffect(() => { settingsRef.current = settings; rangeTableRef.current = rangeTable; });
  const runningRef = useRef(false);
  useEffect(() => { runningRef.current = running; }, [running]);

  // The Bluetooth connection in use (Web Bluetooth or the Python bridge).
  const transportRef = useRef<Transport | null>(getSharedTransport() as Transport | null);
  // Functions that end the metadata / sample subscriptions (null = not subscribed).
  const metaUnsubRef = useRef<(() => Promise<void>) | null>(getSharedMetaUnsub());
  const sampleUnsubRef = useRef<(() => Promise<void>) | null>(getSharedSampleUnsub());
  // Raw samples received so far (converted to volts/amps on read).
  const bufferRef = useRef<DsoCaptureBuffer | null>(null);
  // Knows when the current capture is complete (see captureTracker.ts).
  const trackerRef = useRef(new CaptureTracker());
  // Volts (or amps) per raw sample, from the metadata, which can arrive before the buffer exists.
  const scaleRef = useRef(1);
  // What the last capture asked for: used to read its metadata and to disarm it on Stop.
  const lastRequestRef = useRef<LastRequest | null>(null);
  // Whether the Pokit accepts a trigger position (mirrors `extendedSupport`).
  const extendedOkRef = useRef<boolean | null>(null);
  // Capture "generation": bumped on every start and stop; callbacks ignore
  // notifications that belong to an older generation.
  const captureGenRef = useRef(0);
  const startGenRef = useRef(0);
  const isStartingRef = useRef(false); // a start is in progress: ignore double clicks
  const restartPendingRef = useRef(false); // continuous: next capture already scheduled
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rangeWarnedRef = useRef(false); // warn about auto-ranging once per capture
  const captureTimesRef = useRef<number[]>([]); // completion times, for the updates/s readout
  // Always the newest `startCapture`, for the continuous restart timer.
  const startRef = useRef<(autoRestart?: boolean) => Promise<void>>(async () => {});

  // Tell the app shell (status bar) whether the Pokit is connected.
  useEffect(() => {
    useSettingsStore.getState().setPluginConnected("pocketforge", connected);
  }, [connected]);

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current) { clearTimeout(restartTimerRef.current); restartTimerRef.current = null; }
    if (completionTimerRef.current) { clearTimeout(completionTimerRef.current); completionTimerRef.current = null; }
  }, []);

  /** Record whether the Pokit accepts a trigger position, telling the user once if not. */
  const markExtendedSupport = useCallback((supported: boolean | null) => {
    if (extendedOkRef.current === supported) return;
    extendedOkRef.current = supported;
    setExtendedSupport(supported);
    if (supported === false) toast.info("This Pokit does not support a trigger position; the trigger is at the start of the capture.");
  }, []);

  /** Continuous mode: track captures per second over the last few captures. */
  const noteCaptureDone = useCallback(() => {
    const ts = captureTimesRef.current;
    ts.push(performance.now());
    if (ts.length > 6) ts.shift();
    if (ts.length >= 2) setUpdateRate(((ts.length - 1) * 1000) / (ts[ts.length - 1] - ts[0]));
  }, []);

  /** All samples are in. One-shot: show and stop. Continuous: keep it and re-arm after the Gap. */
  const onCaptureComplete = useCallback(() => {
    if (completionTimerRef.current) { clearTimeout(completionTimerRef.current); completionTimerRef.current = null; }
    if (!settingsRef.current.continuous) {
      if (bufferRef.current) setValues(bufferRef.current.values());
      setRunning(false);
      return;
    }
    noteCaptureDone();
    const scale = scaleRef.current;
    setLastCapture(trackerRef.current.samples.map((s) => s * scale));
    if (restartPendingRef.current) return;
    restartPendingRef.current = true;
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (runningRef.current && settingsRef.current.continuous) void startRef.current(true);
    }, settingsRef.current.captureGapMs);
  }, [noteCaptureDone]);

  /** Metadata notification: status, scale, range and (extended) trigger sample of the capture. */
  const handleMetadata = useCallback((m: DsoMetadata) => {
    if (startGenRef.current !== captureGenRef.current) return; // from a stopped capture
    setMeta(m);
    const req = lastRequestRef.current;
    if (req?.triggerSample !== undefined) {
      if (m.triggerSample === undefined) markExtendedSupport(false); // firmware without extended records
      else if (m.status === DsoStatus.Done && m.triggerSample <= m.numberOfSamples) {
        markExtendedSupport(true);
        setCaptureTrigger({ sample: m.triggerSample, level: req.level, rising: req.rising });
      }
    }
    if (m.scale > 0) {
      scaleRef.current = m.scale;
      const buf = bufferRef.current;
      if (buf) {
        buf.updateScale(settingsRef.current.continuous ? STREAM_BUFFER_EXPECTED : m.numberOfSamples, m.scale, m.samplingRate);
        setValues(buf.values()); // samples may have arrived before the scale
      }
    }
    const wanted = settingsRef.current.range;
    if (m.range !== wanted && !rangeWarnedRef.current) {
      const label = (r: number) => rangeTableRef.current.find((o) => o.value === r)?.label ?? `range ${r}`;
      toast.warning(`Device auto-ranged to ${label(m.range)} (requested ${label(wanted)})`);
      rangeWarnedRef.current = true;
    }
    if (m.status === DsoStatus.Done) {
      // Done arrives before the samples: the capture completes once they are in.
      const tracker = trackerRef.current;
      if (tracker.markDone(m.numberOfSamples)) onCaptureComplete();
      else if (tracker.awaitingSamples && !completionTimerRef.current) {
        completionTimerRef.current = setTimeout(() => {
          completionTimerRef.current = null;
          if (trackerRef.current.forceComplete()) onCaptureComplete();
        }, COMPLETION_TIMEOUT_MS);
      }
    }
  }, [markExtendedSupport, onCaptureComplete]);

  /** Sample notification: a chunk of raw samples of the current capture. */
  const handleSamples = useCallback((samples: number[]) => {
    if (startGenRef.current !== captureGenRef.current) return; // from a stopped capture
    const { continuous, windowMs } = settingsRef.current;
    const tracker = trackerRef.current;
    if (continuous) {
      // `a ??= b` means "if a is null or undefined, set it to b".
      bufferRef.current ??= new DsoCaptureBuffer(STREAM_BUFFER_EXPECTED, scaleRef.current);
      const buf = bufferRef.current;
      buf.push(samples);
      // Keep a few windows' worth of samples for the roll display; drop older ones.
      const keep = Math.max(256, windowMs * 25 * CAPTURES_VISIBLE * 3);
      if (buf.count > keep) buf.trim(keep);
      setValues(buf.values());
      ring.push(samples, buf.scale); // feed the roll/sweep animation
      if (tracker.addSamples(samples)) onCaptureComplete();
      return;
    }
    bufferRef.current ??= new DsoCaptureBuffer(lastRequestRef.current?.samples ?? samples.length, scaleRef.current);
    const buf = bufferRef.current;
    buf.push(samples);
    if (tracker.addSamples(samples)) { onCaptureComplete(); return; }
    if (buf.isStale) {
      toast.warning("Capture stalled");
      tracker.forceComplete();
      clearTimers();
      setRunning(false);
      bufferRef.current = null;
      return;
    }
    setValues(buf.values()); // progressive draw while the capture arrives
  }, [ring, onCaptureComplete, clearTimers]);

  /** End both notification subscriptions (also clears the copies other tabs see). */
  const unsubscribe = useCallback(async () => {
    const [m, s] = [metaUnsubRef.current, sampleUnsubRef.current];
    metaUnsubRef.current = null;
    sampleUnsubRef.current = null;
    setSharedMetaUnsub(null);
    setSharedSampleUnsub(null);
    await m?.();
    await s?.();
  }, []);

  /** Stop button: disarm, unsubscribe and reset. */
  const stop = useCallback(async () => {
    // A triggered capture may still be armed: disarm it (Pokit Pro extended Stop).
    // Best effort: any later settings write replaces it anyway.
    const req = lastRequestRef.current;
    const t = transportRef.current;
    if (runningRef.current && req?.triggerSample !== undefined && t?.isConnected) {
      new DsoService(t).setSettings({
        command: DsoCommand.Stop, triggerLevel: 0, mode: req.mode, range: req.range,
        samplingWindowUs: req.windowUs, numberOfSamples: req.samples, triggerSample: 0,
      }).catch(() => { /* ignore */ });
    }
    restartPendingRef.current = false;
    clearTimers();
    captureGenRef.current += 1; // ignore notifications that slip in during unsubscribe
    await unsubscribe();
    bufferRef.current = null;
    scaleRef.current = 1;
    rangeWarnedRef.current = false;
    ring.reset();
    setRunning(false);
  }, [clearTimers, unsubscribe, ring]);

  /**
   * Start one capture. `autoRestart` is true for the automatic next capture in
   * continuous mode: it skips the checks and keeps the data on screen.
   */
  const startCapture = useCallback(async (autoRestart = false) => {
    const t = transportRef.current;
    if (!t || !t.isConnected || isStartingRef.current) return;
    const s = settingsRef.current;
    const triggered = isTriggered(s.command);

    // 1. Checks before a manual Run: switch position and trigger level.
    if (!autoRestart) {
      try {
        const status = await new StatusService(t, StatusServiceUuids.pokitPro).readStatus();
        const pos = getSwitchPosition(status.status);
        if (pos === "A" || pos === "Ω") { toast.warning("Switch to V position for DSO"); return; }
      } catch { /* status unavailable: try anyway */ }
      const limit = rangeTableRef.current.find((r) => r.value === s.range)?.max ?? Infinity;
      if (triggered && Math.abs(s.triggerLevel) > limit) {
        const unit = unitForMode(s.mode);
        toast.error(`Trigger level ${formatSi(s.triggerLevel, unit)} is outside the ±${formatSi(limit, unit)} range`);
        return;
      }
    }

    // 2. Reset for the new capture (a manual Run also clears the screen).
    isStartingRef.current = true;
    clearTimers();
    captureGenRef.current += 1;
    startGenRef.current = captureGenRef.current;
    restartPendingRef.current = false;
    if (!autoRestart) {
      bufferRef.current = null;
      ring.reset();
      captureTimesRef.current = [];
      setValues([]);
      setLastCapture([]);
      setUpdateRate(null);
      setCaptureTrigger(null);
    }
    scaleRef.current = 1;
    rangeWarnedRef.current = false;
    setRunning(true);

    // 3. Work out the request: sample count and window fitted to the Pokit's
    //    limits, plus the trigger position when the Pokit supports it.
    const plan = planDsoCapture(s);
    trackerRef.current.begin(plan.samples);
    // Trigger position needs the Pokit Pro extended settings; single captures only.
    const useExtended = triggered && !s.continuous && extendedOkRef.current !== false;
    const request = {
      command: s.command, triggerLevel: s.triggerLevel, mode: s.mode, range: s.range,
      samplingWindowUs: plan.windowUs, numberOfSamples: plan.samples,
      triggerSample: useExtended ? Math.round(s.triggerPos * plan.samples) : undefined,
    };
    lastRequestRef.current = {
      triggerSample: request.triggerSample, level: s.triggerLevel, rising: s.command === DsoCommand.RisingEdgeTrigger,
      mode: s.mode, range: s.range, windowUs: plan.windowUs, samples: plan.samples,
    };

    // 4. Subscribe (unless continuous mode can reuse the subscriptions) and send.
    try {
      const dso = new DsoService(t);
      // Continuous restarts reuse the live subscriptions: re-subscribing costs
      // several GATT round-trips (~0.6-1 s each over the macOS bridge).
      if (!(autoRestart && metaUnsubRef.current && sampleUnsubRef.current)) {
        await unsubscribe();
        // Subscribe before starting so no notification is missed.
        metaUnsubRef.current = await dso.onMetadata(handleMetadata);
        sampleUnsubRef.current = await dso.onSamples(handleSamples);
        setSharedMetaUnsub(metaUnsubRef.current);
        setSharedSampleUnsub(sampleUnsubRef.current);
      }
      const format = await dso.startDsoWithTriggerPosition(request);
      if (useExtended && format === "legacy") {
        lastRequestRef.current = { ...lastRequestRef.current, triggerSample: undefined };
        markExtendedSupport(false);
      }
    } catch (err) {
      toast.error(isSettingsRejected(err)
        ? `Pokit rejected the capture (${plan.samples} samples in ${formatSi(plan.windowUs / 1e6, "s")}). Limits: 2048 samples, 1 MHz.`
        : `DSO failed: ${err instanceof Error ? err.message : String(err)}`);
      setRunning(false);
    } finally {
      isStartingRef.current = false;
      restartPendingRef.current = false;
    }
  }, [clearTimers, ring, unsubscribe, handleMetadata, handleSamples, markExtendedSupport]);

  useEffect(() => { startRef.current = startCapture; }, [startCapture]);
  /** Run button. */
  const start = useCallback(() => startCapture(false), [startCapture]);

  // Leaving the tab (or unmounting) stops any capture.
  useEffect(() => {
    if (!isActive) return;
    return () => { void stop(); };
  }, [isActive, stop]);

  // Opening the tab while the Meter tab still holds the Pokit: wait (with a
  // notice) until the meter has released its GATT subscriptions.
  useEffect(() => {
    if (!isActive) return;
    // Meter idle: nothing to wait for; the connection check below adopts the transport.
    if (!getSharedMeterBusy() && !getSharedMetaUnsub() && !getSharedSampleUnsub()) return;
    const adopt = () => {
      const t = getSharedTransport();
      if (t?.isConnected) { transportRef.current = t as Transport; setConnected(true); }
    };
    let cancelled = false;
    const toastId = toast.info("Waiting for meter to release GATT…");
    const deadline = setTimeout(() => {
      if (cancelled) return;
      toast.dismiss(toastId);
      toast.warning("GATT release timed out — DSO may not start");
      adopt();
    }, 2000);
    const off = globalBus.on("pocketforge.meter.released", () => {
      if (cancelled) return;
      clearTimeout(deadline);
      toast.dismiss(toastId);
      adopt();
    });
    return () => { cancelled = true; clearTimeout(deadline); off(); toast.dismiss(toastId); };
  }, [isActive]);

  // While the tab is visible, follow (re)connections: a reconnect creates a new
  // transport, and anything bound to the old one is dead.
  useEffect(() => {
    if (!isActive) return;
    const check = () => {
      const t = getSharedTransport();
      if (t?.isConnected) {
        if (getSharedMeterBusy()) return; // meter still releasing GATT; retry next tick
        if (transportRef.current !== t) {
          clearTimers();
          metaUnsubRef.current = null;
          sampleUnsubRef.current = null;
          setSharedMetaUnsub(null);
          setSharedSampleUnsub(null);
          setRunning(false);
          transportRef.current = t as Transport;
          markExtendedSupport(null); // may be a different Pokit
        }
        setConnected(true);
      } else {
        setConnected(false);
        if (runningRef.current) { clearTimers(); setRunning(false); }
      }
    };
    const first = setTimeout(check, 0); // first check right away, outside the effect body
    const id = setInterval(check, 500);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [isActive, clearTimers, markExtendedSupport]);


  return { connected, running, meta, values, lastCapture, captureTrigger, extendedSupport, updateRate, start, stop };
}
