/**
 * pixelBuckets — per-pixel min/max reduction for the roll display.
 *
 * A pixel column cannot show more than the minimum and maximum of the
 * samples falling inside it — so reducing to exactly that loses nothing
 * the eye could have received. This is visually lossless pruning, the
 * doctrine-safe member of the compression family: no threshold decides
 * what counts as silence, a narrow spike moves its bucket's max and
 * survives at any zoom, and holes (NaN) remain holes — a column covering
 * only missing time is itself missing.
 *
 * Pure in sample space: the caller owns the time/x mapping. The window is
 * divided evenly across the columns; when samples are sparser than columns,
 * each sample spans the columns its fractional position covers.
 */

export interface BucketResult {
  mins: Float32Array; // per-column minimum, NaN where the column held no real sample
  maxs: Float32Array; // per-column maximum, same NaN rule
}

export function bucketMinMax(ys: ArrayLike<number>, columns: number): BucketResult {
  const mins = new Float32Array(columns).fill(NaN);
  const maxs = new Float32Array(columns).fill(NaN);
  const n = ys.length;
  if (n === 0 || columns <= 0) return { mins, maxs };

  if (n >= columns) {
    // dense: each column owns a contiguous span of samples
    for (let c = 0; c < columns; c++) {
      const from = Math.floor((c * n) / columns);
      const to = Math.max(from + 1, Math.floor(((c + 1) * n) / columns));
      let lo = Infinity, hi = -Infinity, any = false;
      for (let i = from; i < to && i < n; i++) {
        const v = ys[i];
        if (Number.isNaN(v)) continue;
        any = true;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (any) {
        mins[c] = lo;
        maxs[c] = hi;
      }
    }
  } else {
    // sparse: each sample owns the column(s) its position maps to
    for (let i = 0; i < n; i++) {
      const v = ys[i];
      if (Number.isNaN(v)) continue;
      const c = Math.min(columns - 1, Math.floor((i * columns) / n));
      if (Number.isNaN(mins[c]) || v < mins[c]) mins[c] = v;
      if (Number.isNaN(maxs[c]) || v > maxs[c]) maxs[c] = v;
    }
  }
  return { mins, maxs };
}
