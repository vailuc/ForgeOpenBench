import { useEffect, useRef, useState } from "react";
import { StatusService } from "./StatusService";
import { StatusServiceUuids } from "./uuids";
import { getSharedTransport } from "./sharedTransport";
import { POKIT_MODEL_NAMES, usePokitModel } from "./pokitModel";
import {
  BatteryStatus,
  DeviceStatusCode,
  formatSi,
  type DeviceCharacteristics,
  type DeviceStatus,
} from "./types";
import type { IPokitConnection } from "./BleTransport";
import { toast } from "../../shared/hooks/useToastStore";

function batteryLabel(status: BatteryStatus | undefined): string {
  if (status === undefined) return "";
  return status === BatteryStatus.Good ? "good" : "LOW";
}

function statusLabel(code: DeviceStatusCode): string {
  const name = DeviceStatusCode[code];
  if (!name) return `unknown (${code})`;
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

async function probeStatusService(transport: IPokitConnection): Promise<StatusService> {
  let uuid: string = StatusServiceUuids.pokitPro;
  try {
    await transport.readCharacteristic(uuid, StatusServiceUuids.characteristics.status);
  } catch {
    uuid = StatusServiceUuids.pokitMeter;
  }
  return new StatusService(transport, uuid);
}

export function DeviceInfoView({ isActive }: { isActive: boolean }) {
  const [connected, setConnected] = useState(false);
  const [chars, setChars] = useState<DeviceCharacteristics | null>(null);
  const [status, setStatus] = useState<DeviceStatus | null>(null);
  const [name, setName] = useState("");
  const [renameDraft, setRenameDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const serviceRef = useRef<StatusService | null>(null);
  const model = usePokitModel();

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => Promise<void>) | null = null;

    const attach = async () => {
      const transport = getSharedTransport();
      if (!transport || !transport.isConnected) {
        setConnected(false);
        setChars(null);
        setStatus(null);
        serviceRef.current = null;
        return;
      }
      try {
        const service = await probeStatusService(transport);
        if (cancelled) return;
        serviceRef.current = service;
        setConnected(true);

        const [characteristics, deviceName] = await Promise.all([
          service.readDeviceCharacteristics(),
          service.readName().catch(() => transport.deviceName),
        ]);
        if (cancelled) return;
        setChars(characteristics);
        setName(deviceName);

        unsubscribe = await service.onStatus((s) => setStatus(s));
        const initial = await service.readStatus().catch(() => null);
        if (!cancelled && initial) setStatus(initial);
      } catch {
        if (!cancelled) setConnected(false);
      }
    };

    void attach();
    const poll = setInterval(() => {
      const transport = getSharedTransport();
      if (!transport || !transport.isConnected) {
        setConnected(false);
        setChars(null);
        serviceRef.current = null;
      } else if (!serviceRef.current) {
        void attach();
      }
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(poll);
      if (unsubscribe) void unsubscribe();
    };
  }, []);

  const rename = async () => {
    const service = serviceRef.current;
    const draft = renameDraft.trim();
    if (!service || !draft) return;
    setBusy("rename");
    try {
      await service.setName(draft);
      setName(draft);
      setRenameDraft("");
      toast.success(`Renamed to ${draft} — visible after reconnect`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const flashLed = async () => {
    const service = serviceRef.current;
    if (!service) return;
    setBusy("flash");
    try {
      await service.flashLed();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const toggleTorch = async () => {
    const service = serviceRef.current;
    if (!service) return;
    const next = !torchOn;
    setBusy("torch");
    try {
      await service.setTorch(next);
      setTorchOn(next);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (!connected) {
    return (
      <div className="h-full flex items-center justify-center">
        <p className="text-xs font-mono text-fob-text-dim">
          connect a pokit device to inspect it.
        </p>
      </div>
    );
  }

  const rows: [string, string][] = chars
    ? [
        ["firmware", chars.firmwareVersion],
        ["mac address", chars.macAddress],
        ["max voltage", `${chars.maximumVoltage} V`],
        ["max current", `${chars.maximumCurrent} A`],
        ["max resistance", formatSi(chars.maximumResistance, "Ω")],
        ["max sampling rate", formatSi(chars.maximumSamplingRate, "Hz")],
        ["sampling buffer", `${chars.samplingBufferSize} samples`],
        ["capability mask", `0x${chars.capabilityMask.toString(16).padStart(4, "0")}`],
      ]
    : [];

  return (
    <div className={`h-full overflow-y-auto p-4 font-mono text-xs text-fob-text ${isActive ? "" : ""}`}>
      <div className="max-w-xl mx-auto flex flex-col gap-4">
        {/* Identity */}
        <div className="border border-fob-border rounded bg-fob-bg p-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-bold text-fob-orange">{name || "pokit"}</span>
            {model && <span className="text-fob-text-dim">{POKIT_MODEL_NAMES[model]}</span>}
          </div>
          {status && (
            <div className="mt-2 flex items-center gap-3 text-fob-text-dim">
              <span className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-fob-green animate-pulse" />
                {statusLabel(status.status)}
              </span>
              <span>
                battery {status.batteryVoltage.toFixed(2)} V
                {status.batteryStatus !== undefined && (
                  <span className={status.batteryStatus === BatteryStatus.Low ? "text-fob-red font-bold" : ""}>
                    {" "}· {batteryLabel(status.batteryStatus)}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Characteristics */}
        {chars && (
          <div className="border border-fob-border rounded bg-fob-bg p-3">
            <div className="text-fob-text-dim mb-2">device characteristics</div>
            <div className="flex flex-col gap-1">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <span className="text-fob-text-dim">{label}</span>
                  <span>{value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="border border-fob-border rounded bg-fob-bg p-3 flex flex-col gap-3">
          <div className="text-fob-text-dim">device actions</div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder={name || "new name"}
              maxLength={20}
              className="flex-1 min-w-0 bg-fob-surface border border-fob-border rounded px-2 py-1 text-fob-text placeholder:text-fob-text-dim focus:border-fob-orange outline-none"
              onKeyDown={(e) => { if (e.key === "Enter") void rename(); }}
            />
            <button
              onClick={() => void rename()}
              disabled={!renameDraft.trim() || busy !== null}
              className="px-3 py-1 rounded border border-fob-border text-fob-text-dim hover:text-fob-orange hover:border-fob-orange disabled:opacity-40 disabled:hover:text-fob-text-dim disabled:hover:border-fob-border transition-colors"
            >
              {busy === "rename" ? "…" : "rename"}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void flashLed()}
              disabled={busy !== null}
              className="px-3 py-1 rounded border border-fob-border text-fob-text-dim hover:text-fob-orange hover:border-fob-orange disabled:opacity-40 transition-colors"
              title="Flash the device status LED — identify which unit this is"
            >
              flash led
            </button>
            {model === "pro" && (
              <button
                onClick={() => void toggleTorch()}
                disabled={busy !== null}
                className={`px-3 py-1 rounded border transition-colors disabled:opacity-40 ${
                  torchOn
                    ? "border-fob-orange text-fob-orange bg-fob-orange/10"
                    : "border-fob-border text-fob-text-dim hover:text-fob-orange hover:border-fob-orange"
                }`}
                title="Toggle the built-in torch (Pokit Pro)"
              >
                torch {torchOn ? "on" : "off"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
