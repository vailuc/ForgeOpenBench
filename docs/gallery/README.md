# The Waveform Gallery — a triad capture archive

**Status: pre-fix evidence set.** These images document the instruments as they
actually behaved on 2026-12-24 — including their known defects. They are not
marketing shots; they are evidence. A post-fix reshoot is planned, and the
before/after comparison is part of the point.

## What this is

Thirteen waveforms from an FNIRSI signal generator (in menu order: sine,
square, sawtooth, half-wave, full-wave, step, reverse step, index up, index
down, DC, multi-audio, sink pulse, lorentz), captured simultaneously through
two instruments on the same physical signal:

- **waveforge.png** — Hantek 6022BL via WaveForge scope (DC-coupled)
- **pocketforge-ac.png** — Pokit Pro via PocketForge DSO (**AC-coupled** — see caveats)

Signature frequency of this bench: **1234 Hz / 12345 Hz** — deliberately
non-round values that share no ratio with anyone's sample clock.

## Known caveats — read before interpreting any image

### Pokit captures are AC-coupled

The pokit series was shot with the DSO mode selector on *AC Voltage*. AC
coupling strips DC content by design: unipolar waveforms display zero-centered,
and pure DC reads as noise around zero volts. This is correct instrument
behavior for that mode — but it means waveforms whose identity is their DC
content (half, full, step, revstep, index, dc) do not show their true
baseline here. The Hantek series (DC-coupled) shows the same waveforms truthfully.
The comparison is itself instructive: same wave, same wire, two couplings.

### Pokit `dc/` specimen is doubly weird — and documented

In AC mode, a DC input correctly shows only noise floor (~14 mVpp, mean ≈ 0).
Separately, fw 2.0.4 is known to serve stale/fabricated sample memory in some
regimes (the "count ceiling" investigation — see project docs). Whether this
specimen shows honest noise floor or fabricated texture is *unresolved*;
the bit-identity test protocol exists but had not been applied to this capture.

### Continuous-mode undersampling (pokit)

Pokit continuous mode streams at ~128 kHz (BLE bandwidth — honest physics),
but the UI renders undersampled waveforms without warning. At 1234 Hz the
series here is fine (~100 samples/period). Faster signals in continuous mode
render as confident distortion. Fix planned: validity indicator, see
`.devin/plans/pokit-stale-frame-detection.md`.

### Hantek artifacts are honest too

- Faint ghosting behind fast waveforms is digital-phosphor persistence /
  peak-detect envelope rendering, not signal content.
- The measurement-strip frequency readout sometimes fails to lock or reads
  noise crossings; it never confesses uncertainty. Treat exact F= values
  with suspicion when waveform edges are noisy.

## Provenance

Shot 2026-12-24 on the bench of the project maintainer, three days after the
firmware-2.0.4 count-ceiling investigation. Operator commentary and the full
instrument personality profiles live in `outputs/2026-12-24/triad_calibration_dossier.md`
(dev machine; not published). Original uncropped window captures are retained
outside the repo.

## The plan

1. Ship this set as-is — evidence of what the instruments did
2. Implement the validity layer (stale-frame detection, undersampling warning,
   signal-presence port from Logic mode)
3. Reshoot the full series in DC coupling with the fixed instruments
4. The before/after comparison documents what the fix was worth
