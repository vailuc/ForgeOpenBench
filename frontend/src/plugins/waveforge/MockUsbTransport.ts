import type { IUsbTransport } from "./UsbTransport";
import type { UsbConfig, UsbDataChunk } from "./usbTypes";
import { generateLaTestPattern } from "./laDecoders";

/**
 * Software-only UsbTransport stand-in for smoke-testing the LA live capture
 * path without hardware. Emits the LA test pattern as binary chunks at a
 * throttled cadence, so WaveformLaView behaves exactly as if data were arriving
 * from the USB bridge.
 */
export class MockUsbTransport implements IUsbTransport {
  private dataHandlers = new Set<(chunk: UsbDataChunk) => void>();
  private stopHandlers = new Set<() => void>();
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private config: UsbConfig | null = null;

  async configure(cfg: UsbConfig): Promise<void> {
    this.config = cfg;
  }

  async start(): Promise<void> {
    if (this.running || !this.config) return;
    this.running = true;

    // Cap ingest rate to avoid generating multi-GB patterns during long tests.
    const rate = Math.min(this.config.sample_rate_hz, 2_000_000);
    const bps = this.config.sample_width === 16 ? 2 : 1;
    const width = this.config.sample_width === 16 ? 16 : 8;
    const durationS = 10;
    const { samples } = generateLaTestPattern(rate, durationS);
    const totalSamples = Math.floor(samples.length / bps);
    const chunkSamples = Math.max(1, Math.floor(rate * 0.05)); // 50 ms chunk
    let emitted = 0;

    this.timer = setInterval(() => {
      if (!this.running) return;
      const startSample = emitted;
      const endSample = Math.min(startSample + chunkSamples, totalSamples);
      const byteStart = startSample * bps;
      const byteEnd = endSample * bps;
      const slice = samples.subarray(byteStart, byteEnd);
      if (slice.length === 0) {
        this.stopInternal();
        return;
      }
      emitted = endSample;
      const chunk: UsbDataChunk = {
        mode: "la",
        ts: performance.now() / 1000,
        rate,
        width,
        samples: Math.floor(slice.length / bps),
        b64: "",
        data: slice,
      };
      this.dataHandlers.forEach(h => h(chunk));
      if (emitted >= totalSamples) {
        this.stopInternal();
      }
    }, 50);
  }

  async stop(): Promise<void> {
    this.stopInternal();
  }

  onData(handler: (chunk: UsbDataChunk) => void): () => void {
    this.dataHandlers.add(handler);
    return () => { this.dataHandlers.delete(handler); };
  }

  onStopped(handler: () => void): () => void {
    this.stopHandlers.add(handler);
    return () => { this.stopHandlers.delete(handler); };
  }

  private stopInternal(): void {
    if (!this.running) return;
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopHandlers.forEach(h => h());
  }
}
