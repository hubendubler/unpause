/** Random numbers that are always the same for the same input. */

/** Returns a number from 0 to 1. */
export function hash(n: number): number {
  let x = Math.imul((n | 0) ^ (n >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 2 ** 32;
}

/** Returns numbers between -1 and 1 that change smoothly with `place`. */
export function noise(seed: number, place: number): number {
  const i = Math.floor(place);
  const share = place - i;
  const smoothShare = share * share * (3 - 2 * share);
  const a = hash(seed * 31 + i * 7919);
  const b = hash(seed * 31 + (i + 1) * 7919);
  return (a + (b - a) * smoothShare) * 2 - 1;
}
