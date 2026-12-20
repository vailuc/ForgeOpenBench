import { useEffect, useState } from "react";
import type { IPokitConnection } from "./BleTransport";
import { getSharedTransport } from "./sharedTransport";
import type { PokitModel } from "./types";
import { StatusServiceUuids } from "./uuids";

export const POKIT_MODEL_NAMES: Record<PokitModel, string> = { pro: "Pokit Pro", meter: "Pokit Meter" };

/** The Status service UUID of a model; each model only has its own. */
export function statusServiceUuid(model: PokitModel): string {
  return model === "pro" ? StatusServiceUuids.pokitPro : StatusServiceUuids.pokitMeter;
}

const detected = new WeakMap<IPokitConnection, Promise<PokitModel>>();

/**
 * Which model is on the other end of a connection, found by which Status
 * service it has. Asked once per connection; later calls share the answer.
 */
export function detectPokitModel(transport: IPokitConnection): Promise<PokitModel> {
  let model = detected.get(transport);
  if (!model) {
    model = probe(transport);
    detected.set(transport, model);
    model.catch(() => detected.delete(transport)); // failed: ask again next time
  }
  return model;
}

async function probe(transport: IPokitConnection): Promise<PokitModel> {
  const status = StatusServiceUuids.characteristics.status;
  try {
    await transport.readCharacteristic(StatusServiceUuids.pokitPro, status);
    return "pro";
  } catch {
    await transport.readCharacteristic(StatusServiceUuids.pokitMeter, status); // throws if neither
    return "meter";
  }
}

/**
 * The connected Pokit's model, or null while disconnected or not yet known.
 * Follows the shared connection by itself (checked every 500 ms, like the
 * views do), so any component can use it without passing state around.
 */
export function usePokitModel(): PokitModel | null {
  const [found, setFound] = useState<{ transport: IPokitConnection; model: PokitModel } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let asked: IPokitConnection | null = null;
    const check = () => {
      const transport = getSharedTransport();
      if (!transport?.isConnected || transport === asked) return;
      asked = transport;
      detectPokitModel(transport)
        .then((model) => { if (!cancelled) setFound({ transport, model }); })
        .catch(() => { asked = null; }); // unknown for now: callers use the Pokit Pro tables
    };
    check();
    const timer = setInterval(check, 500);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  // An answer about an earlier connection does not count.
  const current = getSharedTransport();
  if (!found || found.transport !== current || !current?.isConnected) return null;
  return found.model;
}
