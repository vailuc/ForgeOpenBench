/**
 * Hover hints for the Pokit scope, in one place so the wording stays
 * consistent and is easy to review. Shown as tooltips (the `title` attribute).
 */
export const SCOPE_HINTS = {
  // Settings
  mode: "What to capture: voltage or current, DC or AC. Use the matching inputs on the Pokit.",
  range: "Full scale of the capture. A smaller range gives finer steps (10 V: about 5 mV per step); pick the smallest range the signal fits in.",
  trigger: "Free running captures straight away. Rising or falling edge waits until the signal crosses the trigger level.",
  triggerLevel: "The level the signal has to cross to start a triggered capture. You can also drag the triangle on the plot's right edge.",
  triggerPosition: "Where the trigger point sits in a triggered capture; the part before it is pre-trigger. You can also drag the T marker on the plot.",
  window: "How much time one capture covers.",
  samples: "Samples per capture. The Pokit Pro takes up to 2048 samples and samples at up to 1 MHz, so short windows hold fewer samples.",

  // Toolbar
  oneShot: "One-shot: a single capture per Run. Click for continuous captures.",
  continuous: "Continuous: capture again and again until Stop. Click for one-shot.",
  gap: "Pause between captures in continuous mode. Lower = more updates per second; each capture still takes ~0.3 s or more over Bluetooth.",
  draw: "Animate a one-shot capture from left to right over this time. Fast shows it at once.",
  roll: "Roll: the trace scrolls continuously, newest on the right.",
  sweep: "Sweep: the trace is redrawn from the left on every capture, with a fading trail of the previous ones.",
  free: "Free running (no trigger).",
  trig: "Trigger on an edge (rising unless falling is selected).",
  yAxis: "Y axis: Auto rescales to the signal; Fixed holds it at ± the selected range.",
  cursors: "Two time cursors (A, B): drag them on the plot. Measurements then cover only A–B.",
  rel: "REL: show values relative to the average at the moment you press it (zeroes an offset).",
  gate: "GATE: flatten noise near the average (within 2× the noise measured by Calibrate).",
  snr: "SNR: set values within N× the calibrated noise to zero; set N with the slider.",
  calibrate: "Measure the noise of the current capture (probes shorted or on a quiet signal). GATE and SNR use it.",
  null: "NULL: flatten floating-input noise when no signal is present. Off by default — noise on an open input is normal and informative. The raw capture and all measurements are never altered.",
  run: "Start a capture, or arm the trigger (Space).",
  stop: "Stop capturing or disarm the trigger (Space).",
  save: "Save the capture to FOB's server (kept in the browser if the server is unreachable).",
  csv: "Download the capture as CSV (time in ms, value).",
  json: "Download the capture with its settings as JSON.",

  // Measurements
  gated: "Measurements cover only the part between cursors A and B.",
  vpp: "Peak to peak: maximum − minimum.",
  min: "Lowest sample.",
  max: "Highest sample.",
  mean: "Average of all samples (the DC level).",
  rms: "Root mean square: the effective value of the signal.",
  top: "High level: median of the samples in the upper half.",
  base: "Low level: median of the samples in the lower half.",
  positiveWidth: "High time, from the rising to the falling edge at 50 %.",
  negativeWidth: "Low time, from the falling to the rising edge at 50 %.",
  rise: "Rise time, 10 % to 90 % of the step. '<' means faster than one sample.",
  fall: "Fall time, 90 % to 10 % of the step. '<' means faster than one sample.",
  frequency: "From the spacing of the edges; needs at least two rising (or falling) edges.",
  period: "Time from one rising edge to the next.",
  duty: "+Width ÷ period: the share of time the signal is high.",
  edges: "Rising (↑) and falling (↓) edges found in the capture.",
  cursorA: "Cursor A: time · value.",
  cursorB: "Cursor B: time · value.",
  deltaT: "Time from A to B.",
  inverseDeltaT: "1 ÷ Δt: the frequency, if A–B spans exactly one period.",
  deltaV: "Value at B − value at A.",
} as const;
