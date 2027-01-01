export type UsbCaptureMode = "la" | "dso";

export interface UsbDeviceInfo {
  vid: number;
  pid: number;
  name: string;
  mode: UsbCaptureMode;
  needs_fw: boolean;
  fw: string | null;
  address?: number;
  bus?: number;
}

export interface UsbConfig {
  mode: UsbCaptureMode;
  sample_rate_hz: number;
  sample_width: 8 | 16;
  voltage_range?: number; // Vpp for DSO mode (10, 5, 2, 1)
  voltage_range_ch2?: number; // CH2 Vpp (default: same as voltage_range)
  test_signal?: string; // "off", "1kHz", "10kHz", "100kHz"
  sigrok?: boolean;
  sigrok_driver?: string;
}

export interface UsbDataChunk {
  mode: UsbCaptureMode;
  ts: number;
  rate: number;
  width: 8 | 16;
  samples: number;
  b64: string;
  data?: Uint8Array; // raw binary from Rust native capture (no base64)
  captureTsUs?: number; // capture-process timestamp µs — seam detection, not display time
}

export type UsbDataHandler = (chunk: UsbDataChunk) => void;
export type UsbConnectionListener = (connected: boolean) => void;
