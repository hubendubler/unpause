/** The animation loop of the page. It only runs while something moves or has to be repainted. */

export interface Painter {
  paint(now: number): void;
}

/** Is called with every frame until it returns false. */
type Animation = (now: number) => boolean;

const animations = new Set<Animation>();
const outdated = new Set<Painter>();
let requestedFrame = 0;

/** Repaints with the next frame. However often this is called before that, each painter paints only once. */
export function invalidate(painter: Painter) {
  outdated.add(painter);
  requestFrame();
}

/** Starts an animation. The returned function stops it. */
export function animate(animation: Animation): () => void {
  animations.add(animation);
  requestFrame();
  return () => animations.delete(animation);
}

function requestFrame() {
  if (!requestedFrame) requestedFrame = requestAnimationFrame(renderFrame);
}

function renderFrame(now: number) {
  requestedFrame = 0;
  for (const animation of [...animations]) {
    const continues = animation(now);
    if (!continues) animations.delete(animation);
  }

  const painters = [...outdated];
  outdated.clear();
  for (const painter of painters) painter.paint(now);

  if (animations.size || outdated.size) requestFrame();
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const prefersReducedMotion = () => reducedMotion.matches;

export const easeOut = (x: number) => 1 - (1 - x) ** 3;
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
export const mix = (a: number, b: number, share: number) => a + (b - a) * share;

export function clamp(x: number, low: number, high: number): number {
  if (x < low) return low;
  return x > high ? high : x;
}

export interface Flight {
  /** How long the way feels. Zooming counts as well as moving. */
  length: number;
  /** For a moment between 0 and 1: the place on the way, also between 0 and 1, and the width of the view. */
  at(moment: number): [place: number, width: number];
}

/**
 * The smoothest way from one place and zoom to another. Long trips zoom out, travel, and zoom in again.
 * From "Smooth and efficient zooming and panning" by van Wijk and Nuij (2003). The short names are those of the paper.
 */
export function flight(w0: number, w1: number, distance: number): Flight {
  const rho = 1.42;
  const u1 = Math.abs(distance);
  const isOnlyZoom = u1 < 1e-6 * Math.max(w0, w1);
  if (isOnlyZoom) {
    const zoom = Math.log(w1 / w0);
    return { length: Math.abs(zoom) / rho, at: moment => [moment, w0 * Math.exp(zoom * moment)] };
  }

  const b0 = (w1 ** 2 - w0 ** 2 + rho ** 4 * u1 ** 2) / (2 * w0 * rho ** 2 * u1);
  const b1 = (w1 ** 2 - w0 ** 2 - rho ** 4 * u1 ** 2) / (2 * w1 * rho ** 2 * u1);
  const r0 = -Math.asinh(b0);
  const r1 = -Math.asinh(b1);
  const length = (r1 - r0) / rho;
  return {
    length,
    at(moment) {
      const s = rho * length * moment + r0;
      const place = (w0 / (rho ** 2 * u1)) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0));
      const width = (w0 * Math.cosh(r0)) / Math.cosh(s);
      return [place, width];
    },
  };
}
