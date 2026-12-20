import { describe, it, expect } from "vitest";
import { DsoService, isSettingsRejected } from "../DsoService";
import type { IPokitConnection } from "../BleTransport";
import { DsoCommand, MeterMode } from "../types";

function fakeTransport(writes: ArrayBuffer[], fail: (buf: ArrayBuffer) => Error | null): IPokitConnection {
  return {
    isConnected: true, deviceName: "fake", canReconnect: false, wasIntentionalDisconnect: false,
    onConnectionChange: () => () => {},
    requestAndConnect: async () => {}, reconnect: async () => {}, disconnect: () => {},
    readCharacteristic: async () => new DataView(new ArrayBuffer(0)),
    subscribeCharacteristic: async () => async () => {},
    writeCharacteristic: async (_s, _c, value) => {
      writes.push(value);
      const err = fail(value);
      if (err) throw err;
    },
  };
}

describe("DsoService.startDsoWithTriggerPosition", () => {
  const settings = {
    command: DsoCommand.RisingEdgeTrigger, triggerLevel: 2, mode: MeterMode.DcVoltage,
    range: 2, samplingWindowUs: 10_000, numberOfSamples: 1024, triggerSample: 256,
  };

  it("sends the 17-byte packet when the device accepts it", async () => {
    const writes: ArrayBuffer[] = [];
    const dso = new DsoService(fakeTransport(writes, () => null));
    expect(await dso.startDsoWithTriggerPosition(settings)).toBe("extended");
    expect(writes.map((w) => w.byteLength)).toEqual([17]);
  });

  it("falls back to 13 bytes when the 17-byte packet is refused", async () => {
    const writes: ArrayBuffer[] = [];
    const dso = new DsoService(fakeTransport(writes, (b) => (b.byteLength === 17 ? new Error("GATT Error 0x0d: invalid length") : null)));
    expect(await dso.startDsoWithTriggerPosition(settings)).toBe("legacy");
    expect(writes.map((w) => w.byteLength)).toEqual([17, 13]);
  });

  it("rethrows a settings rejection (0x80) without retrying", async () => {
    const writes: ArrayBuffer[] = [];
    const dso = new DsoService(fakeTransport(writes, () => new Error("GATT Protocol Error: Application-specific Error 0x80")));
    await expect(dso.startDsoWithTriggerPosition(settings)).rejects.toThrow("0x80");
    expect(writes).toHaveLength(1);
  });

  it("rethrows when the retry fails too (e.g. disconnected)", async () => {
    const writes: ArrayBuffer[] = [];
    const dso = new DsoService(fakeTransport(writes, () => new Error("Not connected")));
    await expect(dso.startDsoWithTriggerPosition(settings)).rejects.toThrow("Not connected");
  });

  it("recognises settings rejections", () => {
    expect(isSettingsRejected(new Error("Application-specific Error 0x80"))).toBe(true);
    expect(isSettingsRejected(new Error("timeout"))).toBe(false);
  });
});
