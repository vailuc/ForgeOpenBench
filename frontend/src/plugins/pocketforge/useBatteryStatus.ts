import { useEffect, useState } from "react";
import { getSharedTransport } from "./sharedTransport";
import { StatusService } from "./StatusService";
import { detectPokitModel, statusServiceUuid } from "./pokitModel";
import { BatteryStatus, ChargingStatus, batteryPercent, type DeviceStatus } from "./types";

/** The Pokit does not send battery updates by itself, so read the status this often. */
const POLL_MS = 60_000;
/** Below this charge a rechargeable battery is shown as low. */
const LOW_PERCENT = 15;

export interface BatteryInfo {
  status: DeviceStatus;
  /** Pokit Pro: rechargeable Li-ion. Pokit Meter: coin cell, no percentage. */
  rechargeable: boolean;
}

export interface BatteryLevel {
  voltage: number;
  /** Rough charge 0-100 for a rechargeable battery; null for a coin cell. */
  percent: number | null;
  low: boolean;
  /** Only sent by rechargeable devices; null when unknown. */
  charge: "charging" | "charged" | "not charging" | null;
}

const CHARGE_TEXT: Record<ChargingStatus, BatteryLevel["charge"]> = {
  [ChargingStatus.Discharging]: "not charging",
  [ChargingStatus.Charging]: "charging",
  [ChargingStatus.Charged]: "charged",
};

/** What the indicator shows, from one status reading. */
export function batteryLevel({ status, rechargeable }: BatteryInfo): BatteryLevel {
  let percent = rechargeable ? batteryPercent(status.batteryVoltage) : null;
  // Charging raises the cell voltage: show 100 % only once the device says "charged".
  if (percent !== null && status.chargingStatus === ChargingStatus.Charging) percent = Math.min(percent, 99);
  return {
    voltage: status.batteryVoltage,
    percent,
    // Trust the device's own Low flag; also warn early on a nearly empty Li-ion.
    low: status.batteryStatus === BatteryStatus.Low || (percent !== null && percent < LOW_PERCENT),
    charge: status.chargingStatus === undefined ? null : CHARGE_TEXT[status.chargingStatus] ?? null,
  };
}

/**
 * Battery state of the connected Pokit, read when it connects and then once a
 * minute. Returns null while disconnected or before the first reading.
 */
export function useBatteryStatus(connected: boolean): BatteryInfo | null {
  // Remember which connection a reading came from, so a reconnect starts blank.
  const [reading, setReading] = useState<{ transport: unknown; info: BatteryInfo } | null>(null);

  useEffect(() => {
    const transport = getSharedTransport();
    if (!connected || !transport) return;
    let cancelled = false;

    const read = async (): Promise<BatteryInfo> => {
      const model = await detectPokitModel(transport);
      const status = await new StatusService(transport, statusServiceUuid(model)).readStatus();
      return { status, rechargeable: model === "pro" }; // Pokit Meter: coin cell
    };
    const update = () => {
      read()
        .then((info) => { if (!cancelled) setReading({ transport, info }); })
        .catch(() => { /* keep the last reading; try again on the next tick */ });
    };

    update();
    const timer = setInterval(update, POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [connected]);

  if (!connected || !reading || reading.transport !== getSharedTransport()) return null;
  return reading.info;
}
