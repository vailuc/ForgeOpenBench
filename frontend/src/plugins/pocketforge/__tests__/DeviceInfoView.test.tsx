import { beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ConnectionListener, IPokitConnection } from "../BleTransport";
import { DeviceInfoView } from "../DeviceInfoView";
import { setSharedTransport } from "../sharedTransport";
import { StatusServiceUuids } from "../uuids";

const CHARS = StatusServiceUuids.characteristics;

function characteristicsPayload(): DataView {
  // fw 2.0, maxV 600, maxI 10, maxR 4000, maxSamp 1000, buf 2048, caps 0x000f, mac 01:02:03:04:05:06
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 2); // fw major
  view.setUint8(1, 0); // fw minor
  view.setUint16(2, 600, true);
  view.setUint16(4, 10, true);
  view.setUint16(6, 4000, true);
  view.setUint16(8, 1000, true);
  view.setUint16(10, 2048, true);
  view.setUint16(12, 0x000f, true);
  bytes.set([1, 2, 3, 4, 5, 6], 14);
  return new DataView(bytes.buffer);
}

function statusPayload(status: number, batteryVolts: number): DataView {
  const bytes = new Uint8Array(6);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, status);
  view.setFloat32(1, batteryVolts, true);
  view.setUint8(5, 1); // BatteryStatus.Good
  return new DataView(bytes.buffer);
}

class MockTransport implements IPokitConnection {
  private connected = true;
  private listeners = new Set<ConnectionListener>();
  writes: { service: string; char: string; data: ArrayBuffer }[] = [];
  statusHandler: ((view: DataView) => void) | null = null;

  get isConnected() { return this.connected; }
  get deviceName() { return "Mock Pokit"; }
  get canReconnect() { return true; }
  get wasIntentionalDisconnect() { return false; }

  onConnectionChange(listener: ConnectionListener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async requestAndConnect() {}
  async reconnect() {}
  disconnect() {}

  async readCharacteristic(service: string, char: string) {
    if (char === CHARS.deviceCharacteristics) return characteristicsPayload();
    if (char === CHARS.name) {
      return new DataView(new TextEncoder().encode("Pokit Pro").buffer as ArrayBuffer);
    }
    if (char === CHARS.status) return statusPayload(0, 3.91);
    if (service === "0000180a-0000-1000-8000-00805f9b34fb") {
      return new DataView(new TextEncoder().encode("2.0.8").buffer as ArrayBuffer);
    }
    throw new Error(`unexpected read ${service}/${char}`);
  }

  async writeCharacteristic(service: string, char: string, data: ArrayBuffer) {
    this.writes.push({ service, char, data });
  }

  async subscribeCharacteristic(_service: string, char: string, handler: (view: DataView) => void) {
    if (char === CHARS.status) this.statusHandler = handler;
    return async () => {};
  }
}

async function settle(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("DeviceInfoView", () => {
  let container: HTMLDivElement;
  let root: Root;
  let transport: MockTransport;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    transport = new MockTransport();
    setSharedTransport(transport);
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  function mount() {
    act(() => {
      root = createRoot(container);
      root.render(<DeviceInfoView isActive={true} />);
    });
  }

  it("renders device characteristics once probed", async () => {
    mount();
    await settle(120);
    const text = container.textContent ?? "";
    expect(text).toContain("Pokit Pro");
    expect(text).toContain("2.0.8"); // full firmware, not just "2.0"
    expect(text).toContain("06:05:04:03:02:01"); // display order reversed, uppercase
    expect(text).toContain("600"); // max voltage
    expect(text).toContain("2048"); // sampling buffer
  });

  it("shows live battery voltage", async () => {
    mount();
    await settle(120);
    expect(container.textContent).toContain("3.91");
  });

  it("rename writes the encoded name to the device", async () => {
    mount();
    await settle(120);
    const input = container.querySelector("input");
    expect(input).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Bench Pokit");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const renameBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.match(/rename/i));
    expect(renameBtn).toBeTruthy();
    await act(async () => {
      renameBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    const nameWrite = transport.writes.find((w) => w.char === CHARS.name);
    expect(nameWrite).toBeTruthy();
    expect(new TextDecoder().decode(nameWrite!.data)).toBe("Bench Pokit");
  });

  it("flash LED writes a single 1 byte", async () => {
    mount();
    await settle(120);
    const flashBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.match(/flash/i));
    expect(flashBtn).toBeTruthy();
    await act(async () => {
      flashBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    const flashWrite = transport.writes.find((w) => w.char === CHARS.flashLed);
    expect(flashWrite).toBeTruthy();
    expect(Array.from(new Uint8Array(flashWrite!.data))).toEqual([1]);
  });

  it("torch toggle is available (pro model probe succeeds by default)", async () => {
    mount();
    await settle(120);
    const torchBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.match(/torch/i));
    expect(torchBtn).toBeTruthy();
    await act(async () => {
      torchBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    const torchWrite = transport.writes.find((w) => w.char === CHARS.torch);
    expect(torchWrite).toBeTruthy();
    expect(Array.from(new Uint8Array(torchWrite!.data))).toEqual([1]);
  });

  it("shows a quiet placeholder when disconnected", async () => {
    setSharedTransport(null);
    mount();
    await settle(60);
    const text = container.textContent ?? "";
    expect(text).toMatch(/connect/i);
    expect(container.querySelector("input")).toBeNull();
  });
});
