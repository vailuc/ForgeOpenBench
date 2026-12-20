import { describe, it, expect } from "vitest";
import type { IPokitConnection } from "../BleTransport";
import { StatusService } from "../StatusService";
import { BatteryStatus, ChargingStatus, DeviceStatusCode, type DeviceStatus } from "../types";
import { batteryLevel } from "../useBatteryStatus";
import { StatusServiceUuids } from "../uuids";

/** Status record: status byte, battery voltage (float32), then optional extra bytes. */
function statusRecord(volts: number, ...extra: number[]): DataView {
  const b = new DataView(new ArrayBuffer(5 + extra.length));
  b.setUint8(0, DeviceStatusCode.Idle);
  b.setFloat32(1, volts, true);
  extra.forEach((x, i) => b.setUint8(5 + i, x));
  return b;
}

const readStatus = (record: DataView) =>
  new StatusService({ readCharacteristic: async () => record } as unknown as IPokitConnection, StatusServiceUuids.pokitPro).readStatus();

describe("StatusService.readStatus", () => {
  it("reads the charging byte of the 8-byte record (Pokit Pro)", async () => {
    // As read from a Pokit Pro (firmware 2.0.8): 4.035 V, Good, switch 0, discharging.
    const s = await readStatus(statusRecord(4.035, BatteryStatus.Good, 0, ChargingStatus.Discharging));
    expect(s.batteryVoltage).toBeCloseTo(4.035, 3);
    expect(s.batteryStatus).toBe(BatteryStatus.Good);
    expect(s.chargingStatus).toBe(ChargingStatus.Discharging);
  });

  it("leaves the charging status unset for shorter records", async () => {
    const s = await readStatus(statusRecord(3.0, BatteryStatus.Good));
    expect(s.batteryStatus).toBe(BatteryStatus.Good);
    expect(s.chargingStatus).toBeUndefined();
  });
});

const status = (batteryVoltage: number, extra: Partial<DeviceStatus> = {}): DeviceStatus =>
  ({ status: DeviceStatusCode.Idle, batteryVoltage, batteryStatus: BatteryStatus.Good, ...extra });

describe("batteryLevel", () => {
  it("shows a percentage for the rechargeable Pokit Pro", () => {
    expect(batteryLevel({ status: status(4.035), rechargeable: true })).toMatchObject({ percent: 88, low: false });
  });

  it("shows no percentage for the Pokit Meter's coin cell", () => {
    expect(batteryLevel({ status: status(2.95), rechargeable: false })).toMatchObject({ percent: null, voltage: 2.95, low: false });
  });

  it("is low when the device says so or a Li-ion is nearly empty", () => {
    expect(batteryLevel({ status: status(2.6, { batteryStatus: BatteryStatus.Low }), rechargeable: false }).low).toBe(true);
    expect(batteryLevel({ status: status(3.35), rechargeable: true }).low).toBe(true); // ~14 %
  });

  it("estimates Li-ion charge from the resting-voltage table", () => {
    const pct = (v: number) => batteryLevel({ status: status(v), rechargeable: true }).percent;
    expect([4.2, 4.19, 4.05, 3.8, 3.6, 3.1, 3.0].map(pct)).toEqual([100, 100, 90, 60, 37, 0, 0]);
  });

  it("shows at most 99 % while charging", () => {
    const pct = (c: ChargingStatus) => batteryLevel({ status: status(4.2, { chargingStatus: c }), rechargeable: true }).percent;
    expect(pct(ChargingStatus.Charging)).toBe(99);
    expect(pct(ChargingStatus.Charged)).toBe(100);
  });

  it("reports the charging state when the device sends it", () => {
    const charge = (c?: ChargingStatus) => batteryLevel({ status: status(4.0, { chargingStatus: c }), rechargeable: true }).charge;
    expect(charge(ChargingStatus.Charging)).toBe("charging");
    expect(charge(ChargingStatus.Charged)).toBe("charged");
    expect(charge(ChargingStatus.Discharging)).toBe("not charging");
    expect(charge(undefined)).toBeNull();
  });
});
