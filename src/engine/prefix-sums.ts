/**
 * Prefix sums: entry i is the sum of the first i values. With them, the sum of any range is the
 * difference of two entries, no matter how long the range is.
 */

export function prefixSums(count: number, valueAt: (i: number) => number): Float64Array {
  const sums = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) {
    sums[i + 1] = sums[i] + valueAt(i);
  }
  return sums;
}

/** The sum of the values from index `from` up to, but not including, `to`. */
export function sumBetween(sums: Float64Array, from: number, to: number): number {
  return sums[to] - sums[from];
}
