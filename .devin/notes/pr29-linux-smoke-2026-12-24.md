# PR #29 Linux bench smoke — cross-platform replication + firmware arbiter

[ghola:ThomasSwift] 2026-12-24 UTC (bench session 2026-12-23 ~22:35–22:46 EST)

Hardware: bench Pokit Pro "Sparky" (5C:02:72:09:B0:7F), Linux/BlueZ via
pokit-bridge websocket. Harnesses: `_scratch/pr29-eval/smoke/smoke_pokit_pr29.py`,
`triggered_live.py`; raw artifacts in `_scratch/pr29-eval/smoke/`.

## Firmware arbiter — the 2048/4096 device-truth table

| fw | max samples accepted | evidence |
|---|---|---|
| 2.0.4 (Sparky) | 4096+ accepted, full delivery @409.6kHz/10ms window | this smoke, 7/7 |
| 2.0.8 (Sebastian) | 2048 hard cap, ATT 0x80 rejection at 2049; ~1.4µs/sample above 1024 | his fw-2.0.8 measurements (PR #29 body, dsoLimits.ts) |

Both true; truth is firmware-dependent. Pokit clamped the cap in a later
firmware. Sebastian's planCapture clamps ALL firmware to 2048 — safe on
2.0.8, reduces working capability on 2.0.4. Not a merge blocker
(conservative default correct); firmware-adaptive caps = natural follow-up
issue. NOTE: 4096-on-2.0.4 sample VALIDITY (signal fidelity at 409.6kHz)
not yet established — delivery yes, authenticity unmeasured.

## Smoke verdicts (7/7 + money shot)

- legacy 13B capture: 512/512 complete
- extended 17B trigger position: echo MATCH (256) — core feature replicates
  on Linux+2.0.4
- metadata-before-samples ordering REPLICATED on 2.0.4 — the captureTracker
  premise is cross-firmware valid
- back-to-back x5: all 512/512 complete
- triggered capture with no signal: device correctly WAITS (no fire, no
  garbage)
- status extended bytes: 8 bytes, viable

## Money shot — live finger-noise triggered capture (60Hz mains hum, operator-held probe)

rising edge, level 0.1V, 50ms window, 1024 samples, trigger position 256:

- TRIGGERED, 1024/1024 samples, echo trig=256
- samples around idx 256: -0.085, -0.091, -0.106, -0.006 | 0.094, 0.142, 0.152
  — the upward 0.1V crossing sits EXACTLY at the requested trigger index:
  physics-verified, not just echo-verified
- pre-trigger data valid: 256 real samples (-1.56V..+0.586V)
- Vpp 3.29V finger hum
- naive zero-crossing freq analysis overcounts (~560Hz vs 60Hz mains) —
  accidental demonstration of WHY his MAD+hysteresis pulse-metrics design
  is necessary

## Firmware-flash question — excavated 2026-12-24 (vendor sources, verbatim evidence)

DOWNGRADE = DEAD PATH, vendor policy verbatim (Pokit live Q&A, publ. 2022):
"Why can't you revert to a previous firmware? ...the most important for
Pokit Pro is safety because we have to meet a higher requirement for
security and safety. So if there is a safety-related fix in an update, we
don't want users to be able to undo it." Anti-rollback is deliberate and
safety-grounded — the one domain the reverse-engineering blessing does
NOT extend over. No negotiation, no measurement value justifies it.

UPGRADE = possible, official: Silicon Labs OTA via the vendor app
(SoC: EFR32BG12). One-way door.

## THE CLAMP ANSWER WAS IN THE CHANGELOG (Pokit Pro 2.0.8 release notes)

- "New: Overhaul DSO code for clamp sync capability and much faster
  single-channel performance"
- "Fix: A number of free run sync 'glitches' at faster sampling rates"

Implications:
1. The 2048 cap in 2.0.8 is part of a deliberate DSO overhaul, not arbitrary
2. Pre-2.0.8 firmware HAD glitches at faster sampling rates — our fw-2.0.4
   4096-sample deliveries are now SUSPECT DATA, validity prior downgraded
   (exact scope of "sync glitches" unclear — multi-device sync vs single-
   channel fidelity — but the fast-sampling paths were buggy in some dimension)
3. Sebastian's planCapture clamp isn't just conservative — it shields users
   from a bug class the vendor themselves patched. Design verdict upgraded.
4. "the vendor can't tell it through words" amendment: sometimes the truth
   is in the release notes, if you read them like a measurement instrument

## Bonus lane discovery: multi-device synchronized capture

The extended packet's sync role/group bytes map to a real feature: up to
4 Pokit Pros synchronized (1 trigger + 3 slaves, 1-2µs skew, per vendor
mail published by Øyvind Teig). Sebastian writes role=0/group=0
(independent). Multi-Pokit synchronized capture = future FOB feature lane,
parked-not-queued.

## Upgrade verdict (deferred-decision gate)

Not now. Gate: complete fw-2.0.4 high-rate fidelity probing FIRST (real
test signal at high sample counts) — the one measurement impossible after
the one-way door. Then upgrade for fleet representation (users run 2.0.8+).
Federated-bench note: Sebastian's macOS bench already covers 2.0.8 — the
wave's distributed topology means same-hardware controlled comparison is
not worth irreversibility.

## CRUCIBLE VERDICT (2026-12-24 ~00:04-00:05 EST, FNIRSI 50kHz Lorentzian pulses, 0.8V)

fw-2.0.4 high-rate corruption REPRODUCED — the over-cap 4096/409.6kHz path
delivers corrupt data: 17 pulses detected of ~500 transmitted, intervals
chaotic (4..317 spread), amplitudes impossible (1.669V on a 0.8V signal —
byte-misalignment/interleaving corruption signature). Meanwhile SAME device,
same signal, same minute: 1MHz/1024 and 500kHz/2048 captures fully authentic
(correct pulse counts 52/51 and 205/205, correct amplitudes, regular intervals).

Consequences, all banked:
1. Yesterday's "4096 accepted on 2.0.4" is re-read: not capability — TRAPDOOR.
   Delivery completeness is not data validity. Sample-count verification is
   necessary but NOT sufficient — integrity needs waveform-level validation.
   (House lesson, durable: count the samples AND convict the waveform.)
2. Sebastian's planCapture clamp promoted: conservative -> necessary. The
   clamp shields every FOB user from a reproducible corruption path.
3. Vendor changelog "glitches at faster sampling rates" = confirmed by
   independent measurement. The fw-truth table gains its verdict row.
4. 200kHz/1024 row inconclusive — peak detection unreliable at 4 samples/
   period for narrow Lorentzians; needs FFT/shape analysis, not a device fault.
5. Corruption boundary sits between 2048@500kHz (clean) and 4096@409.6kHz
   (corrupt) — mechanism unknown (byte-shift? interleave? transfer overflow?).
   Hantek reference leg + mechanism analysis = follow-up lanes.

Artifacts: _scratch/pr29-eval/smoke/crucible-000444.json + crucible-run1.log
FNIRSI handheld siggen as source: 50kHz Lorentzian pulses — good crucible
signal (narrow peaks expose timing corruption; no flat segments to hide in)

## CRUCIBLE-2 — BOUNDARY ISOLATED: count-dependent, NOT rate-dependent (00:13 EST, 12369Hz pulses @1.5V)

A: 4096@409.6kHz — corrupt (110/124 peaks, 77% regular, vmax 1.669V impossible)
B: 4096@102.4kHz — CORRUPT AT SLOW RATE (282/495, 63%) ← the assassin leg
C: 2048@409.6kHz — CLEAN (62/62 exact, 100%, spread 33..34)
D: 1024@1MHz — clean control (13/13)
E: 2048@819.2kHz — CLEAN even at 819kHz (31/31, 100%)

VERDICT: corruption follows the sample COUNT (>2048), not the sampling rate.
2048 is the device's memory-architecture truth on ALL firmware: fw 2.0.4
accepts oversized requests and returns silent garbage; fw 2.0.8 rejects them
honestly (ATT 0x80). The overhaul didn't impose the cap — it made the device
stop lying about it. Corruption signature: impossible amplitudes (1.669V on
1.5V pulses), chaotic intervals (3..303 spread), wholesale pulse loss.

DEAD PATH banked: fw-adaptive cap relaxation — measured dead. No firmware
exists where >2048 is safe. Sebastian's universal clamp = correct everywhere.
HOUSE LAW banked: counting delivered samples is necessary but NOT sufficient —
yesterday's over-cap "validation" passed only because no signal was present
to corrupt. Waveforms must be CONVICTED, not just counted.

Artifacts: crucible2-001345.json + crucible2-run1.log

## Public evidence beats deployed (2026-12-24 ~00:30 EST)

- PR29 comment 8020316760: Linux replication report (7/7 smoke + money-shot
  trigger verification + fw-divergence table + changelog strengthening)
- PR29 comment 8021728175: crucible results — count-dependent corruption,
  universal-clamp validation, convict-not-count methodology, honest timeline
  (siggen gear only recently gathered; not on hand at July build)
- ARMED LANE (committed, not parked): Hantek+WaveForge dual-duty counter-
  verification — FOB's thesis demo, two instruments one bench. Awaits fresh
  bench session; the showcase artifact (README-grade) is the goal, not the
  verdict (already banked).
- fw-upgrade decision: measured, not speculative — 2.0.4 measurement season
  closed tonight (crucible complete); upgrade to 2.0.8 now unblocked whenever
  operator chooses. One-way door discipline satisfied.
