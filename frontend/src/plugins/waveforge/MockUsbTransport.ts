import type { IUsbTransport } from "./UsbTransport";
import type { UsbConfig, UsbDataChunk } from "./usbTypes";
import { generateLaTestPattern } from "./laDecoders";

/**
 * Software-only UsbTransport stand-in for smoke-testing the LA live capture
 * path without hardware. Emits the LA test pattern as binary chunks at a
 * throttled cadence, so WaveformLaView behaves exactly as if data were arriving
 * from the USB bridge.
 *
 * Uses 8-bit width at 1 MHz to match the Pattern button exactly.
 * The full 1-second pattern is generated once and streamed in 50ms chunks;
 * after the pattern data ends, the remaining chunks are idle zeros.
 */
export class MockUsbTransport implements IUsbTransport {
  private dataHandlers = new Set<(chunk: UsbDataChunk) => void>();
  private stopHandlers = new Set<() => void>();
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private config: UsbConfig | null = null;
  private _effectiveRate = 0;
  private _effectiveWidth: 8 | 16 = 8;

  get effectiveSampleRate(): number { return this._effectiveRate; }
  get effectiveWidth(): 8 | 16 { return this._effectiveWidth; }
  get effectiveChannelLabels(): string[] {
    return ["UART_TX", "I2C_SCL", "I2C_SDA", "SPI_MOSI", "SPI_MISO", "SPI_SCK", "SPI_CS"];
  }

  async configure(cfg: UsbConfig): Promise<void> {
    this.config = cfg;
    // Always use 8-bit at 1 MHz to match the Pattern button.
    this._effectiveRate = 1_000_000;
    this._effectiveWidth = 8;
  }

  async start(): Promise<void> {
    if (this.running || !this.config) return;
    this.running = true;

    const rate = this._effectiveRate;
    const bps = 1; // always 8-bit
    const width = 8;
    const durationS = 1;
    const totalSamples = rate * durationS;
    const chunkSamples = Math.max(1, Math.floor(rate * 0.05)); // 50 ms = 50k samples

    // Generate the full 1-second pattern once — same as Pattern button.
    const { samples: patternSamples } = generateLaTestPattern(rate, 1);
    const patternByteLen = patternSamples.length; // 1M bytes (1s at 1MHz)

    let emitted = 0;

    this.timer = setInterval(() => {
      if (!this.running) return;
      const startSample = emitted;
      const endSample = Math.min(startSample + chunkSamples, totalSamples);
      if (startSample >= totalSamples) {
        this.stopInternal();
        return;
      }
      const nSamples = endSample - startSample;
      const data = new Uint8Array(nSamples * bps);

      // Copy pattern data for the first 1 second, then idle zeros.
      if (startSample < patternByteLen) {
        const srcStart = startSample;
        const srcEnd = Math.min(endSample, patternByteLen);
        data.set(patternSamples.subarray(srcStart, srcEnd), 0);
      }

      emitted = endSample;
      const chunk: UsbDataChunk = {
        mode: "la",
        ts: performance.now() / 1000,
        rate,
        width,
        samples: nSamples,
        b64: "",
        data,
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
