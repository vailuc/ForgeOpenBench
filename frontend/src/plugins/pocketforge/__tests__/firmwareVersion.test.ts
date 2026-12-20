import { describe, expect, it } from "vitest";
import type { IPokitConnection } from "../BleTransport";
import { StatusService, fullFirmwareVersion } from "../StatusService";
import { DeviceInformationUuids, StatusServiceUuids } from "../uuids";

describe("fullFirmwareVersion", () => {
  it("uses the Device Information revision when it extends major.minor", () => {
    expect(fullFirmwareVersion("2.0", "2.0.8")).toBe("2.0.8");
    expect(fullFirmwareVersion("2.0", "2.0.8\0\0")).toBe("2.0.8");
    expect(fullFirmwareVersion("2.0", "2.0")).toBe("2.0");
  });

  it("keeps major.minor when the revision is missing, odd or disagrees", () => {
    expect(fullFirmwareVersion("2.0", null)).toBe("2.0");
    expect(fullFirmwareVersion("2.0", "")).toBe("2.0");
    expect(fullFirmwareVersion("2.0", "v2.0.8-beta")).toBe("2.0");
    expect(fullFirmwareVersion("2.0", "2.01")).toBe("2.0");
    expect(fullFirmwareVersion("2.0", "1.9.3")).toBe("2.0");
  });
});

/** Device characteristics record: fw 2.0, limits, then a 6-byte MAC. */
function characteristicsRecord(): DataView {
  const b = new Uint8Array(20);
  b[0] = 2; b[1] = 0;
  return new DataView(b.buffer);
}

function fakeTransport(firmwareRevision: string | null): IPokitConnection {
  const read = async (service: string, char: string): Promise<DataView> => {
    if (char === StatusServiceUuids.characteristics.deviceCharacteristics) return characteristicsRecord();
    if (service === DeviceInformationUuids.service && firmwareRevision !== null) {
      return new DataView(new TextEncoder().encode(firmwareRevision).buffer);
    }
    throw new Error("characteristic not found");
  };
  return { readCharacteristic: read } as unknown as IPokitConnection;
}

describe("StatusService.readDeviceCharacteristics", () => {
  it("reports the full firmware version when the device offers it", async () => {
    const ss = new StatusService(fakeTransport("2.0.8"), StatusServiceUuids.pokitPro);
    expect((await ss.readDeviceCharacteristics()).firmwareVersion).toBe("2.0.8");
  });

  it("falls back to major.minor when Device Information cannot be read", async () => {
    const ss = new StatusService(fakeTransport(null), StatusServiceUuids.pokitPro);
    expect((await ss.readDeviceCharacteristics()).firmwareVersion).toBe("2.0");
  });
});
