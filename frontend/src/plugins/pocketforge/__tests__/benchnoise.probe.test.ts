import { describe, it, expect } from "vitest";
import { analyzePulses } from "../pulseMetrics";
import { assessPresence } from "../signalPresence";
import floatingFixture from "./fixtures/bench-floating-42mvpp.json";
import toggleFixture from "./fixtures/bench-siggen-toggle.json";

/** Bench-derived regression fixtures (2026-12-25 cruciform session): real
 *  pokit captures exported from the live instrument during the PR40 bench
 *  verification. The floating specimen convicts the noise-floor path with
 *  physical noise texture; the toggle specimen convicts amplitude presence. */
describe("bench noise probe — real exported floating captures", () => {
  const load = (d: { ys: number[]; sampleRate: number; range: number }) =>
    ({ ys: d.ys, rate: d.sampleRate, rangeIdx: d.range });

  it("42mVpp floating specimen — pulse analysis and presence at 10V range", () => {
    const { ys, rate } = load(floatingFixture);
    const pm = analyzePulses(ys, rate);
    console.log("frequency:", pm.frequency, "hasEdges:", pm.hasEdges, "rising:", pm.rising.length, "falling:", pm.falling.length);
    const r = assessPresence(ys, { rangeMax: 10, frequencyHz: pm.frequency });
    console.log("presence:", r.present, r.reason, "span:", r.span);
    // floating noise must read absent — the regime the lamp/hint depends on
    expect(r.present).toBe(false);
  });

  it("on/off toggle specimen — presence verdict on the mixed frame", () => {
    const { ys, rate } = load(toggleFixture);
    const pm = analyzePulses(ys, rate);
    console.log("toggle frequency:", pm.frequency);
    const r = assessPresence(ys, { rangeMax: 10, frequencyHz: pm.frequency });
    console.log("toggle presence:", r.present, r.reason);
    expect(r.present).toBe(true);
  });
});

describe("bench dc-rail fixture — Seb's case in physical volts", () => {
  it("noisy 1.33V rail at 10V range reads present via dc-offset, amplitude test fails", async () => {
    const d = (await import("./fixtures/bench-dc-rail-noisy.json")).default;
    const pm = analyzePulses(d.ys, d.sampleRate);
    const r = assessPresence(d.ys, { rangeMax: 10, frequencyHz: pm.frequency });
    console.log("rail frequency:", pm.frequency, "| presence:", r.present, r.reason, "| span:", r.span);
    // span 95mV < 2% of 10V (200mV): amplitude alone cannot save it.
    // |mean| 1.33V >> 1% of 10V: the dc-offset witness must be what fires.
    expect(r.present).toBe(true);
    expect(r.reason).toBe("dc-offset");
  });
});
