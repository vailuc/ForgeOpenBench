import type uPlot from "uplot";

// Decimals needed to tell ticks `step` apart (in label units), but at least `min`.
function tickDecimals(step: number, min: number): number {
  let d = min;
  while (d < 6 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-3) d++;
  return d;
}

export function timeAxisValues(_u: uPlot, splits: number[]): string[] {
  const maxVal = Math.max(...splits.map(Math.abs));
  const step = splits.length > 1 ? Math.abs(splits[1] - splits[0]) : 0;
  const label = (scale: number, min: number, unit: string) => {
    const d = tickDecimals(step * scale, min);
    return splits.map(v => `${(v * scale).toFixed(d)}${unit}`);
  };
  if (maxVal < 1e-6) return label(1e9, 0, "ns");
  if (maxVal < 1e-3) return label(1e6, 1, "µs");
  if (maxVal < 1)    return label(1e3, 0, "ms");
  return label(1, 2, "s");
}

export function freqAxisValues(_u: uPlot, splits: number[]): string[] {
  const maxVal = Math.max(...splits);
  if (maxVal >= 1e6) return splits.map(v => `${(v / 1e6).toFixed(1)}MHz`);
  if (maxVal >= 1e3) return splits.map(v => `${(v / 1e3).toFixed(1)}kHz`);
  return splits.map(v => `${v.toFixed(0)}Hz`);
}

export function makeVoltAxisValues(vpp: number): (_u: uPlot, splits: number[]) => string[] {
  const useMV = vpp < 2;
  return (_u, splits) => {
    if (useMV) return splits.map(v => `${(v * 1e3).toFixed(0)}mV`);
    return splits.map(v => `${v.toFixed(2)}V`);
  };
}
