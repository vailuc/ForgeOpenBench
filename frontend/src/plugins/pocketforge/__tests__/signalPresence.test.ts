import { describe, it, expect } from "vitest";
import { assessPresence } from "../signalPresence";

/** Deterministic pseudo-noise around 0 with the given peak-to-peak span. */
function noiseFrame(n: number, span: number, seed = 42): number[] {
  let s = seed;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out.push(((s / 0x7fffffff) - 0.5) * span);
  }
  return out;
}

function sineFrame(n: number, amp: number, periods = 4, offset = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(offset + amp * Math.sin((i / n) * periods * 2 * Math.PI));
  return out;
}

describe("assessPresence — floating-input nulling", () => {
  it("marks empty frames absent", () => {
    const r = assessPresence([], {});
    expect(r.present).toBe(false);
    expect(r.reason).toBe("empty");
  });

  it("marks small-span noise absent — the floating-input case", () => {
    // measured pokit floating noise specimen: ~14mVpp at the 2V range
    const r = assessPresence(noiseFrame(1024, 0.014), { rangeMax: 2 });
    expect(r.present).toBe(false);
    expect(r.reason).toBe("noise-floor");
  });

  it("marks a real volt-scale signal present", () => {
    const r = assessPresence(sineFrame(1024, 0.53), { rangeMax: 2, frequencyHz: 1234 });
    expect(r.present).toBe(true);
    expect(r.reason).toBe("signal-amplitude");
  });

  it("keeps small periodic signals present via frequency lock — ripple protection", () => {
    // 20mV ripple at 2V range is below the amplitude threshold but periodic
    const r = assessPresence(sineFrame(1024, 0.010), { rangeMax: 2, frequencyHz: 100 });
    expect(r.present).toBe(true);
    expect(r.reason).toBe("periodic-lock");
  });

  it("marks small non-periodic drift absent without a lock", () => {
    const r = assessPresence(sineFrame(1024, 0.010), { rangeMax: 2, frequencyHz: NaN });
    expect(r.present).toBe(false);
    expect(r.reason).toBe("noise-floor");
  });

  it("scales the threshold with range — same noise at 600V range is noise, at 250mV range is bigger fraction", () => {
    // 100mVpp of noise: invisible at 600V range (below 2% = 12V), present-worthy at 250mV
    const big = assessPresence(noiseFrame(1024, 0.1), { rangeMax: 600 });
    expect(big.present).toBe(false);
    const small = assessPresence(noiseFrame(1024, 0.1), { rangeMax: 0.25 });
    expect(small.present).toBe(true);
  });

  it("uses the floor threshold when range is unknown", () => {
    const r = assessPresence(noiseFrame(1024, 0.008), {});
    expect(r.present).toBe(false);
  });

  it("rejects the measured 12mV continuous-mode specimen even with range unknown — the flapping regression", () => {
    // real capture 2026-12-24: continuous-mode floating noise spanned 12.0057mV,
    // and the 12mV floor let it pass as a signal. The floor is now above it.
    const r = assessPresence(noiseFrame(1024, 0.0120057), { frequencyHz: NaN });
    expect(r.present).toBe(false);
  });

  it("rejects noise up to twice the calibrated floor when calibration exists", () => {
    // user calibrated 13.21mVpp noise: gate becomes 26.42mV
    const r = assessPresence(noiseFrame(1024, 0.020), { rangeMax: 2, calibratedNoisePp: 0.01321, frequencyHz: NaN });
    expect(r.present).toBe(false);
  });

  it("still passes a real signal well above the calibrated gate", () => {
    const r = assessPresence(sineFrame(1024, 0.5), { rangeMax: 2, calibratedNoisePp: 0.01321, frequencyHz: 1234 });
    expect(r.present).toBe(true);
  });

  it("unipolar DC-offset noise still counts as noise when span is small", () => {
    // floating input with offset: mean far from zero but tiny span
    const frame = noiseFrame(1024, 0.010).map((v) => v + 0.7);
    const r = assessPresence(frame, { rangeMax: 2, frequencyHz: NaN });
    expect(r.present).toBe(false);
  });
});

describe("presence hysteresis", () => {
  it("requires consecutive absent frames before masking", () => {
    // imported here to keep the pure assessor simple — hysteresis is a wrapper
    return import("../signalPresence").then(({ PresenceFilter }) => {
      const f = new PresenceFilter();
      expect(f.update(false)).toBe(false); // first absent: still unmasked
      expect(f.update(false)).toBe(true);  // second consecutive absent: mask
      expect(f.update(false)).toBe(true);  // stays masked
    });
  });

  it("unmasks on a single present frame", () => {
    return import("../signalPresence").then(({ PresenceFilter }) => {
      const f = new PresenceFilter();
      f.update(false);
      f.update(false); // masked now
      expect(f.update(true)).toBe(false); // present: unmask immediately
    });
  });

  it("resets the absent streak when a present frame intervenes", () => {
    return import("../signalPresence").then(({ PresenceFilter }) => {
      const f = new PresenceFilter();
      f.update(false);
      f.update(true);  // streak broken
      expect(f.update(false)).toBe(false); // first absent again: unmasked
    });
  });
});
