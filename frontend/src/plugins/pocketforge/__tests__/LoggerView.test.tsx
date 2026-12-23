import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ConnectionListener, IPokitConnection } from "../BleTransport";
import { LoggerView } from "../LoggerView";
import { clearMeterSamples, pushMeterSample } from "../sharedMeterStore";
import { setSharedTransport } from "../sharedTransport";

class MockTransport implements IPokitConnection {
  private connected = true;
  private listeners = new Set<ConnectionListener>();
  subscribeCount = 0;
  unsubscribeCount = 0;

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
  disconnect() { this.setConnected(false); }

  async readCharacteristic() {
    return new DataView(new Uint8Array([0]).buffer);
  }

  async writeCharacteristic() {}

  async subscribeCharacteristic() {
    this.subscribeCount++;
    return async () => { this.unsubscribeCount++; };
  }

  setConnected(connected: boolean) {
    this.connected = connected;
    for (const listener of this.listeners) listener(connected);
  }
}

async function settle(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("LoggerView hardware-button subscription", () => {
  let container: HTMLDivElement;
  let root: Root;
  let transport: MockTransport;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    clearMeterSamples();
    transport = new MockTransport();
    setSharedTransport(transport);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    setSharedTransport(null);
    clearMeterSamples();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not resubscribe for every meter sample", async () => {
    await act(async () => { root.render(<LoggerView />); });
    await settle(80);
    expect(transport.subscribeCount).toBe(1);

    pushMeterSample({ timestamp: 1, value: 1, unit: "V", mode: "DC Voltage" });
    await settle(150);
    pushMeterSample({ timestamp: 2, value: 2, unit: "V", mode: "DC Voltage" });
    await settle(150);

    expect(transport.subscribeCount).toBe(1);
  });

  it("resubscribes after the transport disconnects and reconnects", async () => {
    await act(async () => { root.render(<LoggerView />); });
    await settle(80);
    expect(transport.subscribeCount).toBe(1);

    act(() => { transport.setConnected(false); });
    await settle(80);
    act(() => { transport.setConnected(true); });
    await settle(650);

    expect(transport.subscribeCount).toBe(2);
  });
});
