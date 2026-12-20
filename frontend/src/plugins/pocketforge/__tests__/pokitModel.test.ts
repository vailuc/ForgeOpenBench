import { describe, it, expect, vi } from "vitest";
import type { IPokitConnection } from "../BleTransport";
import { detectPokitModel, statusServiceUuid } from "../pokitModel";
import { StatusServiceUuids } from "../uuids";

/** A connection that only has the given Status services. */
function device(...services: string[]) {
  const readCharacteristic = vi.fn(async (service: string) => {
    if (services.includes(service)) return new DataView(new ArrayBuffer(8));
    throw new Error("service not found");
  });
  return { transport: { readCharacteristic } as unknown as IPokitConnection, readCharacteristic };
}

describe("detectPokitModel", () => {
  it("recognises a Pokit Pro and a Pokit Meter by their Status service", async () => {
    expect(await detectPokitModel(device(StatusServiceUuids.pokitPro).transport)).toBe("pro");
    expect(await detectPokitModel(device(StatusServiceUuids.pokitMeter).transport)).toBe("meter");
  });

  it("asks the device only once per connection", async () => {
    const d = device(StatusServiceUuids.pokitPro);
    await detectPokitModel(d.transport);
    await detectPokitModel(d.transport);
    expect(d.readCharacteristic).toHaveBeenCalledTimes(1);
  });

  it("fails for a device with neither service, and asks again next time", async () => {
    const d = device();
    await expect(detectPokitModel(d.transport)).rejects.toThrow();
    await expect(detectPokitModel(d.transport)).rejects.toThrow();
    expect(d.readCharacteristic).toHaveBeenCalledTimes(4); // Pro + Meter, twice
  });
});

describe("statusServiceUuid", () => {
  it("returns each model's Status service", () => {
    expect(statusServiceUuid("pro")).toBe(StatusServiceUuids.pokitPro);
    expect(statusServiceUuid("meter")).toBe(StatusServiceUuids.pokitMeter);
  });
});
