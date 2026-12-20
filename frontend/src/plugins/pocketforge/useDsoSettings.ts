import { useCallback, useEffect, useState } from "react";
import { DSO_MAX_SAMPLES } from "./dsoLimits";
import { DsoCommand, MeterMode, migrateLegacyDsoRange } from "./types";

/** User settings of the Pokit scope, persisted in localStorage. */
export interface DsoViewSettings {
  mode: MeterMode;
  /** Range byte; its meaning depends on the Pokit model (see rangesForMode in types.ts). */
  range: number;
  command: DsoCommand;
  triggerLevel: number;
  /** Trigger point position in a triggered one-shot capture, 0 (left) .. TRIGGER_POS_MAX. */
  triggerPos: number;
  windowMs: number;
  numSamples: number;
  continuous: boolean;
  /** Pause between continuous captures. */
  captureGapMs: number;
  displayMode: "roll" | "sweep";
  /** One-shot "Draw" animation length; 0 = draw at once. */
  crawlDurationMs: number;
  yAuto: boolean;
  cursorsOn: boolean;
}

export const TRIGGER_POS_MAX = 0.95;
export const CAPTURE_GAP_OPTIONS = [0, 100, 200, 500, 1000];

const STORAGE_KEY = "fob_dso_settings";
/** Version of the range table the saved `range` byte refers to (2 = dokit's). */
const RANGE_TABLE_VERSION = 2;
const SAVE_DEBOUNCE_MS = 500;

const DEFAULTS: DsoViewSettings = {
  mode: MeterMode.DcVoltage,
  range: 2, // 10 V
  command: DsoCommand.FreeRunning,
  triggerLevel: 0,
  triggerPos: 0.25,
  windowMs: 10,
  numSamples: 1024,
  continuous: false,
  captureGapMs: 200,
  displayMode: "roll",
  crawlDurationMs: 0,
  yAuto: false, // an auto axis rescales every frame in roll/sweep, which is jarring
  cursorsOn: false,
};

/** The meter modes the Pokit's scope can capture in. */
const SCOPE_MODES: readonly MeterMode[] = [MeterMode.DcVoltage, MeterMode.AcVoltage, MeterMode.DcCurrent, MeterMode.AcCurrent];

const isVoltageMode = (mode: unknown) =>
  mode === undefined || mode === MeterMode.DcVoltage || mode === MeterMode.AcVoltage;

/** Read saved settings, migrating and clamping values written by older versions. */
export function loadDsoSettings(storage: Pick<Storage, "getItem"> = localStorage): DsoViewSettings {
  let saved: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (parsed && typeof parsed === "object") saved = parsed;
  } catch { /* corrupt entry: use defaults */ }

  const s: DsoViewSettings = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS) as (keyof DsoViewSettings)[]) {
    if (typeof saved[key] === typeof DEFAULTS[key]) (s[key] as unknown) = saved[key];
  }
  // Ranges saved before the range table was corrected referred to other bytes.
  if (typeof saved.range === "number" && saved.rangeTable !== RANGE_TABLE_VERSION) {
    s.range = migrateLegacyDsoRange(isVoltageMode(saved.mode), saved.range);
  }
  s.numSamples = Math.min(DSO_MAX_SAMPLES, s.numSamples); // older versions allowed 8192
  s.triggerPos = Math.min(TRIGGER_POS_MAX, Math.max(0, s.triggerPos));
  if (!CAPTURE_GAP_OPTIONS.includes(s.captureGapMs)) s.captureGapMs = DEFAULTS.captureGapMs;
  if (!SCOPE_MODES.includes(s.mode)) s.mode = DEFAULTS.mode; // e.g. Idle (0) or a meter-only mode
  if (s.displayMode !== "roll" && s.displayMode !== "sweep") s.displayMode = DEFAULTS.displayMode;
  return s;
}

/**
 * Scope settings and a function to change some of them, e.g.
 * `update({ windowMs: 20 })` (`Partial<…>` = any subset of the fields).
 * Saved to the browser half a second after the last change.
 */
export function useDsoSettings(): [DsoViewSettings, (patch: Partial<DsoViewSettings>) => void] {
  const [settings, setSettings] = useState(() => loadDsoSettings());

  useEffect(() => {
    const id = setTimeout(() => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, rangeTable: RANGE_TABLE_VERSION }));
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [settings]);

  const update = useCallback((patch: Partial<DsoViewSettings>) => setSettings((s) => ({ ...s, ...patch })), []);
  return [settings, update];
}
