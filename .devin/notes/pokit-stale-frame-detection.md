# Pokit stale-frame detection + masking (user proposal 2026-12-24)

## The idea (bench operator, verbatim intent)

"detect that stale pattern, if always same, mask it off" — when the pokit DSO
replays fabricated/stale memory, detect the repetition and mask it rather than
plotting phantom data as if live.

## Why it is implementable TODAY (measured ground truth)

The morning's bit-identity science provides the detector calibration:

- LIVE captures, even of flat DC at slow rates: only 6.8-6.9% of samples
  bit-identical between consecutive frames (real amplifier noise never repeats)
- CURSED/fabricated captures: 100% bit-identical replays of frozen memory

Detector rule: compare each new frame with the previous one;
if the fraction of bit-identical samples exceeds ~95% across a full frame,
the data cannot be live — flag as stale. No live signal path on this hardware
ever produces near-identical consecutive frames; the noise floor itself
guarantees decorrelation. The detector is physics-backed, not heuristic.

## UX semantics (design choices, undecided)

- MASK: blank/freeze the plot + "stale data" indicator (user's suggestion)
- FLAG-ONLY: plot dimmed with a staleness badge (keeps evidence visible)
- AUTO-RECOVER: on stale detection, force re-acquisition; only mask if
  the next frame is ALSO identical (sustained staleness = genuine wedge;
  single repeat could be a transport glitch)
- Edge case to respect: triggered one-shot mode legitimately shows
  unchanged data if never re-triggered — staleness detection must only
  apply to free-running/continuous acquisition, or track frame GENERATION
  not display content. Triggered-mode semantics unmapped (see dossier:
  phase-lock mystery) — needs care.

## Placement

Sebastian's captureTracker (merged #29) is the natural home — it already
counts samples rather than trusting Done-metadata; staleness detection is
the same philosophy extended from frame completeness to frame freshness.
Pokit-side evidence collection: triad_capture.py already implements
bit-identity comparison (`.devin/scratch/triad_capture.py`).

## Provenance

User suggestion during gallery session 2026-12-24, after observing the
phantom-repeat-with-no-signal behavior live (dossier addendum same date).

## Companion defect — continuous-mode silent undersampling (2026-12-24, user-discovered)

User observation, same evening: continuous mode at 2048 requested samples renders
a 12.3kHz staircase as chunky distorted pseudo-steps, while one-shot at identical
settings renders it crisp and correct. Evidence from the app's own status lines:

- continuous: rate 128 kHz, 64 samples across a 500µs window (~10 samples/period
  at 12.3kHz — severe shape aliasing)
- one-shot: rate 1 MHz, 500 samples across the same window (~80+ samples/period)

The 128kHz continuous cap is plausibly honest physics (BLE streaming bandwidth),
but the UI renders undersampled waveforms with no warning. The instrument knows
rate, window, and can estimate signal frequency — it has every ingredient for a
validity indicator ("undersampled — shape unreliable") and displays nothing.

Same design family as stale-frame masking: the instrument must confess its
limitations. Validity layer covers: staleness (bit-identity), undersampling
(samples/period at measured freq), and count-ceiling proximity. All three are
the same feature: computed confidence in what is being drawn.

## Key evidence — the confession layer already exists in LOGIC mode (2026-12-24)

User-captured comparison, same input state, two modes:

- Logic mode, signal present: status reads "LIVE · Signal 1.3V · SNR ..."
- Logic mode, signal OFF: status reads "LIVE · No signal", trace drops to
  clean LOW flatline, display says "No data found" — NO phantom noise
- DSO mode, same dead input: noise texture rendered with no absence indication

The app already performs signal-presence detection and SNR tracking in the
logic lane. The DSO lane lacks it entirely. Implications:

1. The no-input DSO "noise" is NOT environmental pickup (or the floating logic
   input would chatter too — it stays quiet) — it is internally sourced:
   firmware stale/fabricated content or acquisition-path noise injection
2. The validity layer is not a new invention — it is a PORT of an existing
   in-product pattern from Logic to DSO. Implementation cost drops
   dramatically; the reference implementation is one tab away
3. Bonus observation: logic mode ghost-renders the analog waveform behind
   the digital trace — the pokit exposes analog+digital simultaneously on
   the same input, worth confirming in the protocol docs

## Addendum 2026-12-25 — the curse is old and vendor-acknowledged

The predecessor project (vailuc/pokit-pro-web-gui) documented the same defect
class: "Beyond ~2800 samples, the device returns stale/repeated data" —
citing the Pokit Pro 1.6.0 changelog entry "Fix: DSO sending invalid number
of samples in case of BLE timeout". The vendor claimed a fix in the 1.x era,
yet fw 2.0.4 still fabricates/replays (the 4096-curse science of 2026-12-24).
Either the fix was partial (only the timeout-count case) or the defect
regressed in 2.x. Implication for the validity layer: this is a long-lived
firmware family behavior, not a unit-specific quirk — detection is the
correct engineering posture across all pokit firmware versions, and the
vendor's fix claim cannot be trusted as evidence of absence.
