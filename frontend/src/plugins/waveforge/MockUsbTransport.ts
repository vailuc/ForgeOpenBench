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
 * repeated at the start of every 1-second window so that follow-tail always
 * has live data to display.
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

    const rate = Math.min(this.config.sample_rate_hz, 2_000_000);
    const bps = this.config.sample_width === 16 ? 2 : 1;
    const width = this.config.sample_width === 16 ? 16 : 8;
    const durationS = 10;
    const totalSamples = rate * durationS;
    const chunkSamples = Math.max(1, Math.floor(rate * 0.05)); // 50 ms chunk

    // Generate the protocol burst once — it's ~2k samples of UART/I2C/SPI.
    // generateLaTestPattern always produces 1-byte-per-sample data.
    // Expand to 2 bytes per sample (little-endian) when width is 16-bit.
    const burstDurationS = 0.01; // 10ms is enough for all protocol bursts
    const { samples: burstRaw, dataEndSample } = generateLaTestPattern(rate, burstDurationS);
    const burstLen = Math.min(dataEndSample, burstRaw.length); // sample count
    let burstSamples: Uint8Array;
    if (bps === 2) {
      burstSamples = new Uint8Array(burstLen * 2);
      for (let i = 0; i < burstLen; i++) {
        burstSamples[i * 2] = burstRaw[i];     // low byte
        burstSamples[i * 2 + 1] = 0;           // high byte
      }
    } else {
      burstSamples = burstRaw.subarray(0, burstLen);
    }
    const samplesPerSec = rate; // 1 second of samples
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

      // Inject the protocol burst at the start of every 1-second window.
      const secStart = Math.floor(startSample / samplesPerSec) * samplesPerSec;
      const burstStart = secStart;
      const burstEnd = secStart + burstLen; // burstLen is in samples
      if (endSample > burstStart && startSample < burstEnd) {
        const copyStart = Math.max(startSample, burstStart);
        const copyEnd = Math.min(endSample, burstEnd);
        const dstOff = (copyStart - startSample) * bps;
        const srcOff = (copyStart - secStart) * bps;
        const copyLen = (copyEnd - copyStart) * bps;
        data.set(burstSamples.subarray(srcOff, srcOff + copyLen), dstOff);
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
