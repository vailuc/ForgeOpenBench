import { batteryLevel, useBatteryStatus } from "./useBatteryStatus";

/**
 * Battery icon for the PocketForge header. It shows only the charge (the
 * Pokit Pro's percentage, or the voltage of the Pokit Meter's coin cell) and
 * turns red when low; voltage, status and charging state are in the tooltip.
 */
export function BatteryIndicator({ connected }: { connected: boolean }) {
  const info = useBatteryStatus(connected);
  if (!info) return null;
  const { voltage, percent, low, charge } = batteryLevel(info);
  const volts = `${voltage.toFixed(2)} V`;

  const tooltip = [
    percent !== null ? `Battery: about ${percent}% (${volts})` : `Battery: ${volts} (coin cell)`,
    low ? "Low: charge or replace soon" : "Status: good",
    charge ? `Charging: ${charge}` : null,
  ].filter(Boolean).join("\n");

  return (
    <span className={`ml-2 flex items-center gap-1 text-xs font-mono ${low ? "text-fob-red" : "text-fob-green"}`} title={tooltip}>
      <span className="relative inline-block w-5 h-2.5 rounded-sm border border-current">
        <span className={`absolute inset-y-0 left-0 ${low ? "bg-fob-red" : "bg-fob-green"}`} style={{ width: `${percent ?? 100}%` }} />
      </span>
      <span className="w-0.5 h-1 -ml-1 bg-current rounded-r-sm" />
      <span>{percent !== null ? `${percent}%` : volts}</span>
    </span>
  );
}
