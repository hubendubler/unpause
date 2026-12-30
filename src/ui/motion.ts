/** One animation loop for the whole page. Nothing runs while nothing moves. */

export interface Painter { paint(now: number): void }
/** Returns false once it is done. */
type Tick = (now: number) => boolean;

const ticks = new Set<Tick>(), dirty = new Set<Painter>();
let raf = 0;

function frame(now: number) {
  raf = 0;
  for (const t of [...ticks]) if (!t(now)) ticks.delete(t);
  const todo = [...dirty];
  dirty.clear();
  for (const p of todo) p.paint(now);
  if (ticks.size || dirty.size) wake();
}
const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

export function invalidate(p: Painter) { dirty.add(p); wake(); }
export function animate(tick: Tick): () => void { ticks.add(tick); wake(); return () => { ticks.delete(tick); }; }

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const stillness = () => calm.matches;

export const easeOut = (x: number) => 1 - (1 - x) ** 3;
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
export const mix = (a: number, b: number, x: number) => a + (b - a) * x;
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

/**
 * The smoothest way from one place and width to another (van Wijk and Nuij, 2003): far trips zoom out first, travel, and zoom in again.
 * Returns the place between 0 and 1 and the width at any moment, and how long the trip is.
 */
export function flight(w0: number, w1: number, distance: number): { length: number; at(k: number): [place: number, width: number] } {
  const rho = 1.42, d = Math.abs(distance);
  if (d < 1e-6 * Math.max(w0, w1)) {
    const s = Math.log(w1 / w0);
    return { length: Math.abs(s) / rho, at: k => [k, w0 * Math.exp(s * k)] };
  }
  const r2 = rho * rho, edge = (w: number, sign: 1 | -1) => {
    const b = (w1 * w1 - w0 * w0 + sign * r2 * r2 * d * d) / (2 * w * r2 * d);
    return -Math.asinh(b);
  };
  const r0 = edge(w0, 1), r1 = edge(w1, -1), length = (r1 - r0) / rho;
  return {
    length,
    at: k => {
      const s = rho * length * k + r0;
      return [(w0 / (r2 * d)) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0)), (w0 * Math.cosh(r0)) / Math.cosh(s)];
    },
  };
}
