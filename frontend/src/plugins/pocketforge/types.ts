/**
 * Shared enums, structs and range tables for Pokit devices.
 * Values mirror pcolby/dokit's QtPokit definitions.
 */

export enum PokitProduct {
  PokitMeter = 0,
  PokitPro = 1,
}

/** Multimeter / measurement modes (superset across services). */
export enum MeterMode {
  Idle = 0,
  DcVoltage = 1,
  AcVoltage = 2,
  DcCurrent = 3,
  AcCurrent = 4,
  Resistance = 5,
  Diode = 6,
  Continuity = 7,
  Temperature = 8,
  Capacitance = 9,
  ExternalTemperature = 10,
}

/** Status byte semantics for a multimeter Reading (context dependent). */
export enum MeterStatus {
  AutoRangeOff = 0,
  AutoRangeOn = 1,
  Error = 255,
}

export enum DeviceStatusCode {
  Idle = 0,
  MultimeterDcVoltage = 1,
  MultimeterAcVoltage = 2,
  MultimeterDcCurrent = 3,
  MultimeterAcCurrent = 4,
  MultimeterResistance = 5,
  MultimeterDiode = 6,
  MultimeterContinuity = 7,
  MultimeterTemperature = 8,
  DsoModeSampling = 9,
  LoggerModeSampling = 10,
}

/** Map DeviceStatusCode to physical switch position (V | A | Ω | idle). */
export function getSwitchPosition(code: DeviceStatusCode): "V" | "A" | "Ω" | "idle" | "logger" {
  switch (code) {
    case DeviceStatusCode.Idle:
      return "idle";
    case DeviceStatusCode.MultimeterDcVoltage:
    case DeviceStatusCode.MultimeterAcVoltage:
    case DeviceStatusCode.DsoModeSampling:
      return "V";
    case DeviceStatusCode.MultimeterDcCurrent:
    case DeviceStatusCode.MultimeterAcCurrent:
      return "A";
    case DeviceStatusCode.MultimeterResistance:
    case DeviceStatusCode.MultimeterDiode:
    case DeviceStatusCode.MultimeterContinuity:
    case DeviceStatusCode.MultimeterTemperature:
      return "Ω";
    case DeviceStatusCode.LoggerModeSampling:
      return "logger";
    default:
      return "idle";
  }
}

/** True if the switch is on the V position (includes DSO and Logger). */
export function isDsoPosition(code: DeviceStatusCode): boolean {
  return getSwitchPosition(code) === "V" || getSwitchPosition(code) === "logger";
}

export enum BatteryStatus {
  Low = 0,
  Good = 1,
}

/** Charging state, sent by devices with a rechargeable battery (Pokit Pro). Undocumented; see dokit. */
export enum ChargingStatus {
  Discharging = 0,
  Charging = 1,
  Charged = 2,
}

/** DSO acquisition command. */
export enum DsoCommand {
  FreeRunning = 0,
  RisingEdgeTrigger = 1,
  FallingEdgeTrigger = 2,
  ResendData = 3,
  /** Disarm a pending trigger. Pokit Pro, extended (17-byte) settings only. */
  Stop = 8,
}

export enum DsoStatus {
  Done = 0,
  Sampling = 1,
  Error = 255,
}

/** Data logger command. */
export enum LoggerCommand {
  Start = 0,
  Stop = 1,
  Refresh = 2,
}

export enum LoggerStatus {
  Done = 0,
  Sampling = 1,
  BufferFull = 2,
  Error = 255,
}

export const AUTO_RANGE = 255;

/** A selectable range entry for a given mode. */
export interface RangeOption {
  /** Range byte written to the device. */
  value: number;
  /** Human label. */
  label: string;
  /** Maximum value of the range in the mode's base unit (V, A, Ω, F). */
  max: number;
}

/** Pokit Pro range tables (range byte -> label/max). */
export const PokitProRanges = {
  voltage: [
    { value: 0, label: "250 mV", max: 0.25 },
    { value: 1, label: "2 V", max: 2 },
    { value: 2, label: "10 V", max: 10 },
    { value: 3, label: "30 V", max: 30 },
    { value: 4, label: "60 V", max: 60 },
    { value: 5, label: "125 V", max: 125 },
    { value: 6, label: "400 V", max: 400 },
    { value: 7, label: "600 V", max: 600 },
  ] as RangeOption[],
  current: [
    { value: 0, label: "500 µA", max: 0.0005 },
    { value: 1, label: "2 mA", max: 0.002 },
    { value: 2, label: "10 mA", max: 0.01 },
    { value: 3, label: "125 mA", max: 0.125 },
    { value: 4, label: "300 mA", max: 0.3 },
    { value: 5, label: "3 A", max: 3 },
    { value: 6, label: "10 A", max: 10 },
  ] as RangeOption[],
  resistance: [
    { value: 0, label: "30 Ω", max: 30 },
    { value: 1, label: "75 Ω", max: 75 },
    { value: 2, label: "400 Ω", max: 400 },
    { value: 3, label: "5 kΩ", max: 5e3 },
    { value: 4, label: "10 kΩ", max: 10e3 },
    { value: 5, label: "15 kΩ", max: 15e3 },
    { value: 6, label: "40 kΩ", max: 40e3 },
    { value: 7, label: "500 kΩ", max: 500e3 },
    { value: 8, label: "700 kΩ", max: 700e3 },
    { value: 9, label: "1 MΩ", max: 1e6 },
    { value: 10, label: "3 MΩ", max: 3e6 },
  ] as RangeOption[],
  capacitance: [
    { value: 0, label: "100 nF", max: 100e-9 },
    { value: 1, label: "10 µF", max: 10e-6 },
    { value: 2, label: "1 mF", max: 1e-3 },
  ] as RangeOption[],
} as const;

/**
 * Pokit Meter range tables (range byte -> label/max), from dokit's
 * PokitMeter::VoltageRange / CurrentRange / ResistanceRange. The Meter has no
 * capacitance mode.
 */
export const PokitMeterRanges = {
  voltage: [
    { value: 0, label: "300 mV", max: 0.3 },
    { value: 1, label: "2 V", max: 2 },
    { value: 2, label: "6 V", max: 6 },
    { value: 3, label: "12 V", max: 12 },
    { value: 4, label: "30 V", max: 30 },
    { value: 5, label: "60 V", max: 60 },
  ] as RangeOption[],
  current: [
    { value: 0, label: "10 mA", max: 0.01 },
    { value: 1, label: "30 mA", max: 0.03 },
    { value: 2, label: "150 mA", max: 0.15 },
    { value: 3, label: "300 mA", max: 0.3 },
    { value: 4, label: "2 A", max: 2 },
  ] as RangeOption[],
  resistance: [
    { value: 0, label: "160 Ω", max: 160 },
    { value: 1, label: "330 Ω", max: 330 },
    { value: 2, label: "890 Ω", max: 890 },
    { value: 3, label: "1.5 kΩ", max: 1.5e3 },
    { value: 4, label: "10 kΩ", max: 10e3 },
    { value: 5, label: "100 kΩ", max: 100e3 },
    { value: 6, label: "470 kΩ", max: 470e3 },
    { value: 7, label: "1 MΩ", max: 1e6 },
  ] as RangeOption[],
} as const;

/** The two Pokit models. Detected per connection in pokitModel.ts. */
export type PokitModel = "pro" | "meter";

/**
 * Settings saved before the DSO range table was corrected used made-up range
 * bytes (e.g. "10 V" was byte 5, which is 125 V on a Pokit Pro). Maps an old
 * byte to the Pokit Pro byte for the same or next larger range.
 */
export function migrateLegacyDsoRange(isVoltage: boolean, oldByte: number): number {
  // old voltage: 10mV 50mV 250mV 1V 2V 10V 30V 60V 125V 200V
  const voltage = [0, 0, 0, 1, 1, 2, 3, 4, 5, 6];
  // old current: 10µA 100µA 500µA 2mA 10mA 125mA 300mA 1A 2A
  const current = [0, 0, 0, 1, 2, 3, 4, 5, 5];
  const table = isVoltage ? voltage : current;
  return table[oldByte] ?? (isVoltage ? 2 : 0);
}

/** The range in `table` with this byte, or the largest one if the model has no such range. */
export function rangeOrLargest(table: readonly RangeOption[], byte: number): number {
  return table.some((r) => r.value === byte) ? byte : table[table.length - 1]?.value ?? byte;
}

export const AUTO_RANGE_OPTION: RangeOption = {
  value: AUTO_RANGE,
  label: "Auto",
  max: 0,
};

/** Multimeter range table for a mode on the given model (Pokit Pro if unknown). */
export function rangesForMode(mode: MeterMode, model: PokitModel = "pro"): RangeOption[] {
  const ranges = model === "meter" ? PokitMeterRanges : PokitProRanges;
  switch (mode) {
    case MeterMode.DcVoltage:
    case MeterMode.AcVoltage:
      return ranges.voltage;
    case MeterMode.DcCurrent:
    case MeterMode.AcCurrent:
      return ranges.current;
    case MeterMode.Resistance:
      return ranges.resistance;
    case MeterMode.Capacitance:
      return model === "pro" ? PokitProRanges.capacitance : [];
    default:
      return [];
  }
}

/**
 * DSO range table for a mode. The DSO uses the same range bytes as the
 * multimeter (dokit), in voltage and current modes only, without auto-range.
 */
export function dsoRangesForMode(mode: MeterMode, model: PokitModel = "pro"): RangeOption[] {
  const voltageOrCurrent = [MeterMode.DcVoltage, MeterMode.AcVoltage, MeterMode.DcCurrent, MeterMode.AcCurrent];
  return voltageOrCurrent.includes(mode) ? rangesForMode(mode, model) : [];
}

/** Base SI unit for a mode (used by the value formatter). */
export function unitForMode(mode: MeterMode): string {
  switch (mode) {
    case MeterMode.DcVoltage:
    case MeterMode.AcVoltage:
    case MeterMode.Diode:
      return "V";
    case MeterMode.DcCurrent:
    case MeterMode.AcCurrent:
      return "A";
    case MeterMode.Resistance:
      return "Ω";
    case MeterMode.Capacitance:
      return "F";
    case MeterMode.Temperature:
    case MeterMode.ExternalTemperature:
      return "°C";
    case MeterMode.Continuity:
      return "";
    default:
      return "";
  }
}

export function modeLabel(mode: MeterMode): string {
  switch (mode) {
    case MeterMode.Idle:
      return "Idle";
    case MeterMode.DcVoltage:
      return "DC Voltage";
    case MeterMode.AcVoltage:
      return "AC Voltage";
    case MeterMode.DcCurrent:
      return "DC Current";
    case MeterMode.AcCurrent:
      return "AC Current";
    case MeterMode.Resistance:
      return "Resistance";
    case MeterMode.Diode:
      return "Diode";
    case MeterMode.Continuity:
      return "Continuity";
    case MeterMode.Temperature:
      return "Temperature";
    case MeterMode.Capacitance:
      return "Capacitance";
    case MeterMode.ExternalTemperature:
      return "Ext. Temperature";
    default:
      return "Unknown";
  }
}

/** Device characteristics (from the Status service). */
export interface DeviceCharacteristics {
  firmwareVersion: string;
  maximumVoltage: number;
  maximumCurrent: number;
  maximumResistance: number;
  maximumSamplingRate: number;
  samplingBufferSize: number;
  capabilityMask: number;
  macAddress: string;
}

export interface DeviceStatus {
  status: DeviceStatusCode;
  batteryVoltage: number;
  batteryStatus?: BatteryStatus;
  chargingStatus?: ChargingStatus;
}

export interface MeterReading {
  status: MeterStatus;
  value: number;
  mode: MeterMode;
  range: number;
}

export interface DsoMetadata {
  status: DsoStatus;
  scale: number;
  mode: MeterMode;
  range: number;
  samplingWindowUs: number;
  numberOfSamples: number;
  samplingRate: number;
  /**
   * Pokit Pro extended metadata (22 bytes): sample index of the trigger point.
   * Only meaningful when the capture was started with extended settings.
   */
  triggerSample?: number;
}

export interface LoggerMetadata {
  status: LoggerStatus;
  scale: number;
  mode: MeterMode;
  range: number;
  updateIntervalMs: number;
  numberOfSamples: number;
  timestamp: number;
}

const SI_PREFIXES: { factor: number; symbol: string }[] = [
  { factor: 1e9, symbol: "G" },
  { factor: 1e6, symbol: "M" },
  { factor: 1e3, symbol: "k" },
  { factor: 1, symbol: "" },
  { factor: 1e-3, symbol: "m" },
  { factor: 1e-6, symbol: "µ" },
  { factor: 1e-9, symbol: "n" },
  { factor: 1e-12, symbol: "p" },
];

/** Format a value with an automatic SI prefix and unit, e.g. 3.300 V. */
export function formatSi(value: number, unit: string, sigFigs = 4): string {
  if (!Number.isFinite(value)) return `-- ${unit}`.trim();
  if (value === 0) return `0 ${unit}`.trim();
  const abs = Math.abs(value);
  let chosen = SI_PREFIXES[SI_PREFIXES.length - 1];
  for (const p of SI_PREFIXES) {
    if (abs >= p.factor) { chosen = p; break; }
  }
  const scaled = value / chosen.factor;
  const text = scaled.toPrecision(sigFigs);
  const trimmed = parseFloat(text).toString();
  return `${trimmed} ${chosen.symbol}${unit}`.trim();
}

/**
 * Resting voltage of a single Li-ion/LiPo cell at 100 %, 90 %, … 0 % charge
 * (mV). Meshtastic firmware's default table (src/Power.h); a straight line
 * from 3.0 to 4.2 V over-reports badly in the middle of the range.
 */
const LIION_OCV_MV = [4190, 4050, 3990, 3890, 3800, 3720, 3630, 3530, 3420, 3300, 3100];

/** Approximate Li-ion charge (0–100 %) from the cell voltage, interpolating the table. */
export function batteryPercent(voltage: number): number {
  const mv = voltage * 1000;
  if (mv >= LIION_OCV_MV[0]) return 100;
  for (let i = 1; i < LIION_OCV_MV.length; i++) {
    const lo = LIION_OCV_MV[i], hi = LIION_OCV_MV[i - 1];
    if (mv >= lo) return Math.round(100 - 10 * i + (10 * (mv - lo)) / (hi - lo));
  }
  return 0;
}
