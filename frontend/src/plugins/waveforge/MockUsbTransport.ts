import type { IUsbTransport } from "./UsbTransport";
import type { UsbConfig, UsbDataChunk } from "./usbTypes";
import { generateLaTestPattern } from "./laDecoders";

/**
 * Software-only UsbTransport stand-in for smoke-testing the LA live capture
 * path without hardware. Emits the LA test pattern as binary chunks at a
 * throttled cadence, so WaveformLaView behaves exactly as if data were arriving
 * from the USB bridge.
 *
 * The protocol burst (~2k samples of UART/I2C/SPI) is generated once and
 * tiled continuously to fill every chunk, so the waveform and decoders
 * always have live protocol data to display.
 */
export class MockUsbTransport implements IUsbTransport {
  private dataHandlers = new Set<(chunk: UsbDataChunk) => void>();
  private stopHandlers = new Set<() => void>();
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private config: UsbConfig | null = null;
  private _effectiveRate = 0;

  get effectiveSampleRate(): number { return this._effectiveRate; }

  async configure(cfg: UsbConfig): Promise<void> {
    this.config = cfg;
    this._effectiveRate = Math.min(cfg.sample_rate_hz, 2_000_000);
  }

  async start(): Promise<void> {
    if (this.running || !this.config) return;
    this.running = true;

    const rate = this._effectiveRate;
    const bps = this.config.sample_width === 16 ? 2 : 1;
    const width = this.config.sample_width === 16 ? 16 : 8;
    const durationS = 10;
    const totalSamples = rate * durationS;
    const chunkSamples = Math.max(1, Math.floor(rate * 0.05)); // 50 ms chunk

    // Generate one protocol burst — all UART/I2C/SPI data fits in ~2k samples.
    // generateLaTestPattern always produces 1-byte-per-sample data.
    const burstDurationS = 0.01; // 10ms
    const { samples: burstRaw, dataEndSample } = generateLaTestPattern(rate, burstDurationS);
    const burstLen = Math.min(dataEndSample, burstRaw.length); // sample count

    // Expand to 2 bytes per sample (little-endian) when width is 16-bit.
    const burstBytes: Uint8Array = bps === 2
      ? (() => {
          const expanded = new Uint8Array(burstLen * 2);
          for (let i = 0; i < burstLen; i++) {
            expanded[i * 2] = burstRaw[i];
            expanded[i * 2 + 1] = 0;
          }
          return expanded;
        })()
      : burstRaw.subarray(0, burstLen);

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

      // Tile the burst continuously to fill the entire chunk with protocol data.
      const burstByteLen = burstBytes.length;
      for (let off = 0; off < data.length; off += burstByteLen) {
        const copyLen = Math.min(burstByteLen, data.length - off);
        data.set(burstBytes.subarray(0, copyLen), off);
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
