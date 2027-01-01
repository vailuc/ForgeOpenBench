import { describe, it, expect } from "vitest";
import { analyzePulses } from "../pulseMetrics";
import { aliasComb, assessCaptureEvidence } from "../samplingValidity";
import { compressFrameStatePlanes } from "../waveformFrameStates";
import cont1k from "./fixtures/bench-frame-cont-1k.json";
import cont10kNoLock from "./fixtures/bench-frame-cont-10k-nolock.json";
import cont50kAlias from "./fixtures/bench-frame-cont-50k-alias.json";
import cont100kAlias from "./fixtures/bench-frame-cont-100k-alias.json";
import same50kNoLock from "./fixtures/bench-frame-same-50k-nolock.json";
import fast100kControl from "./fixtures/bench-frame-fast-100k-control.json";
import floatingFixture from "./fixtures/bench-floating-42mvpp.json";

interface BenchFixture {
  nominalHz: number;
  sampleRateHz: number;
  volts: number[];
}

function evidenceFor(fixture: BenchFixture) {
  const pulse = analyzePulses(fixture.volts, fixture.sampleRateHz);
  return {
    pulse,
    evidence: assessCaptureEvidence(fixture.volts, fixture.sampleRateHz, pulse),
  };
}

function nearestLane(lanes: { frequencyHz: number }[], targetHz: number): number {
  return Math.min(...lanes.map((lane) => Math.abs(lane.frequencyHz - targetHz)));
}

describe("waveform frame states — bench-derived state evidence", () => {
  it("1 kHz continuous forms stable high/low holds, not sample-scale chaos", () => {
    const { evidence } = evidenceFor(cont1k);
    expect(evidence.frameStates.stats.stableHoldFraction).toBeGreaterThan(0.85);
    expect(evidence.frameStates.stats.transitionFraction).toBeLessThan(0.12);
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.shapeSeverity).toBe("faithful");
  });

  it("10 kHz continuous defeats pulse-frequency lock but spectral evidence convicts undersampling", () => {
    const { pulse, evidence } = evidenceFor(cont10kNoLock);
    expect(Number.isFinite(pulse.frequency)).toBe(false);
    expect(evidence.frameStates.stats.transitionFraction).toBeGreaterThan(0.7);
    expect(evidence.frameStates.stats.stableHoldFraction).toBeLessThan(0.25);
    expect(evidence.frequencySource).toBe("spectral");
    expect(evidence.samplesPerPeriod).toBeLessThan(4);
    expect(evidence.shapeSeverity).toBe("unfaithful");
    expect(evidence.shapeHint).toContain("Undersampled");
  });

  it("50 kHz continuous locks an alias but exposes the frequency comb instead of acquitting silently", () => {
    const { pulse, evidence } = evidenceFor(cont50kAlias);
    expect(pulse.frequency).toBeGreaterThan(1100);
    expect(pulse.frequency).toBeLessThan(1200);
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.shapeSeverity).toBe("faithful");
    expect(evidence.aliasAmbiguous).toBe(true);
    expect(evidence.frequencyIdentity).toBe("ambiguous");
    expect(nearestLane(evidence.aliasLanes, 50_000)).toBeLessThan(100);
  });

  it("100 kHz continuous locks an alias whose folded lane reaches the true source neighborhood", () => {
    const { pulse, evidence } = evidenceFor(cont100kAlias);
    expect(pulse.frequency).toBeGreaterThan(2200);
    expect(pulse.frequency).toBeLessThan(2400);
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.aliasAmbiguous).toBe(true);
    expect(nearestLane(evidence.aliasLanes, 100_000)).toBeLessThan(150);
  });

  it("50 kHz same-window one-shot convicts the edge-no-lock undersampling failure", () => {
    const { pulse, evidence } = evidenceFor(same50kNoLock);
    expect(Number.isFinite(pulse.frequency)).toBe(false);
    expect(evidence.frameStates.stats.transitionFraction).toBeGreaterThan(0.95);
    expect(evidence.frameStates.stats.stableHoldFraction).toBe(0);
    expect(evidence.frequencySource).toBe("spectral");
    expect(evidence.samplesPerPeriod).toBeLessThan(4);
    expect(evidence.shapeSeverity).toBe("unfaithful");
  });

  it("100 kHz fast one-shot is the control: frequency identity narrows and edges are not at-limit", () => {
    const { pulse, evidence } = evidenceFor(fast100kControl);
    expect(Number.isFinite(pulse.frequency)).toBe(true);
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.edgeLimited).toBe(false);
    expect(evidence.aliasLanes).toHaveLength(1);
    expect(evidence.frequencyIdentity).toBe("narrowed");
    expect(evidence.shapeSeverity).not.toBe("unfaithful");
  });

  it("non-periodic sample-scale rail switching remains unresolved when no frequency evidence locks", () => {
    // Deterministic binary data-like texture: mostly one-sample rails with a
    // few two-sample holds. It is not random voltage noise, but it has no
    // periodic lane the rate can honestly measure.
    const samples: number[] = [];
    let seed = 42;
    let level = 1;
    for (let i = 0; i < 256; i++) {
      if (i > 0) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        if (seed / 0x7fffffff < 0.8) level = -level;
      }
      samples.push(level * 0.9);
    }
    const pulse = analyzePulses(samples, 25_600);
    const evidence = assessCaptureEvidence(samples, 25_600, pulse);
    expect(evidence.frequencySource).toBe("none");
    expect(evidence.sampleScaleUnresolved).toBe(true);
    expect(evidence.shapeSeverity).toBe("unfaithful");
  });

  it("floating-input noise does not borrow the severe-undersampling confession", () => {
    const pulse = analyzePulses(floatingFixture.ys, floatingFixture.sampleRate);
    const evidence = assessCaptureEvidence(floatingFixture.ys, floatingFixture.sampleRate, pulse);
    expect(Number.isFinite(pulse.frequency)).toBe(false);
    expect(evidence.frameStates.stats.q90StepRatio).toBeGreaterThan(1.5);
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.shapeSeverity).toBe("faithful");
  });

  it("an explicit absent-input witness suppresses the unresolved accusation even if texture resembles it", () => {
    const pulse = analyzePulses(same50kNoLock.volts, same50kNoLock.sampleRateHz);
    const evidence = assessCaptureEvidence(same50kNoLock.volts, same50kNoLock.sampleRateHz, pulse, { inputPresent: false });
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.shapeSeverity).toBe("faithful");
    expect(evidence.shapeHint).toBeNull();
    expect(evidence.frequencyIdentity).toBe("unknown");
    expect(evidence.aliasLanes).toEqual([]);
    expect(evidence.edgeLimited).toBe(false);
  });
});

describe("sampling validity evidence channels", () => {
  it("edge-limit evidence no longer escalates a comfortable shape verdict", () => {
    const samples = Array.from({ length: 256 }, (_, i) => Math.floor((i + 16) / 64) % 2 ? 1 : -1);
    const pulse = analyzePulses(samples, 25_600);
    expect(pulse.riseAtLimit || pulse.fallAtLimit).toBe(true);
    const evidence = assessCaptureEvidence(samples, 25_600, pulse);
    expect(evidence.edgeLimited).toBe(true);
    expect(evidence.shapeSeverity).toBe("faithful");
    expect(evidence.shapeHint).toBeNull();
  });

  it("quiet input produces quiet frames, not a red sampling accusation", () => {
    const samples = Array.from({ length: 256 }, () => 0);
    const pulse = analyzePulses(samples, 25_600);
    const evidence = assessCaptureEvidence(samples, 25_600, pulse);
    expect(evidence.frameStates.stats.quietFraction).toBe(1);
    expect(evidence.frequencyIdentity).toBe("unknown");
    expect(evidence.sampleScaleUnresolved).toBe(false);
    expect(evidence.shapeHint).toBeNull();
  });

  it("compresses the bitplane to a bounded raster width", () => {
    const samples = cont1k.volts;
    const pulse = analyzePulses(samples, cont1k.sampleRateHz);
    const evidence = assessCaptureEvidence(samples, cont1k.sampleRateHz, pulse);
    const compressed = compressFrameStatePlanes(evidence.frameStates.states, 96);
    expect(compressed.highHold).toHaveLength(96);
    expect(compressed.highHold.some(Boolean)).toBe(true);
    expect(compressed.lowHold.some(Boolean)).toBe(true);
    expect(compressed.rising.some(Boolean)).toBe(true);
    expect(compressed.falling.some(Boolean)).toBe(true);
  });
});

describe("aliasComb", () => {
  it("enumerates direct and folded lanes inside the analog bandwidth", () => {
    const lanes = aliasComb(1_000, 25_600, 200_000);
    expect(lanes).toHaveLength(15);
    expect(lanes.slice(0, 5).map((lane) => Math.round(lane.frequencyHz))).toEqual([
      1_000, 24_600, 26_600, 50_200, 52_200,
    ]);
    expect(lanes[0]).toMatchObject({ family: "direct", order: 0 });
    expect(lanes[1]).toMatchObject({ family: "folded", order: 1 });
  });

  it("narrows at a higher sampling rate", () => {
    expect(aliasComb(10_000, 102_400, 200_000)).toHaveLength(4);
  });

  it("a 1 MHz capture resolves lanes below the 200 kHz analog bandwidth", () => {
    const lanes = aliasComb(100_000, 1_000_000, 200_000);
    expect(lanes).toHaveLength(1);
    expect(lanes[0].frequencyHz).toBeCloseTo(100_000, 6);
  });

  it("rejects non-positive or non-finite evidence", () => {
    expect(aliasComb(NaN, 25_600)).toEqual([]);
    expect(aliasComb(1_000, 0)).toEqual([]);
  });
});
