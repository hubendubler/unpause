import { distance, type Point } from './shapes';

/** Draws a smooth curve through the points, as many short straight lines (centripetal Catmull-Rom spline). */
export function spline(points: readonly Point[], isClosed: boolean): Point[] {
  const count = points.length;
  if (count < 3) return [...points];

  /** The point with this index. An open line goes on in the same direction at both ends. */
  const pointAt = (i: number): Point => {
    if (isClosed) return points[(i + count) % count];
    if (i < 0) return mirror(points[1], points[0]);
    if (i >= count) return mirror(points[count - 2], points[count - 1]);
    return points[i];
  };
  const samples: Point[] = [];
  const segments = isClosed ? count : count - 1;
  for (let i = 0; i < segments; i++) {
    addSegment(samples, pointAt(i - 1), pointAt(i), pointAt(i + 1), pointAt(i + 2));
  }
  samples.push(isClosed ? samples[0] : points[count - 1]);
  return samples;
}

/** The point on the other side of the centre. */
const mirror = ([x, y]: Point, [centreX, centreY]: Point): Point => [
  2 * centreX - x,
  2 * centreY - y,
];

/** Adds the part of the curve from p1 to p2, without p2. */
function addSegment(samples: Point[], p0: Point, p1: Point, p2: Point, p3: Point) {
  const length = distance(p1, p2);
  if (length < 0.01) return;
  const before = Math.sqrt(distance(p0, p1)) || 0.001;
  const inside = Math.sqrt(length);
  const after = Math.sqrt(distance(p2, p3)) || 0.001;

  /** The curve is a cubic polynomial for each of the two axes. `share` goes from 0 to 1. */
  const polynomial = (axis: 0 | 1) => {
    const [a, b, c, d] = [p0[axis], p1[axis], p2[axis], p3[axis]];
    const slope = (c - b) / inside;
    const slopeStart = ((b - a) / before - (c - a) / (before + inside) + slope) * inside;
    const slopeEnd = (slope - (d - b) / (inside + after) + (d - c) / after) * inside;
    const cubic = 2 * (b - c) + slopeStart + slopeEnd;
    const square = c - b - slopeStart - cubic;
    return (share: number) => ((cubic * share + square) * share + slopeStart) * share + b;
  };
  const x = polynomial(0);
  const y = polynomial(1);
  const steps = Math.max(2, Math.ceil(length / 3));
  for (let step = 0; step < steps; step++) samples.push([x(step / steps), y(step / steps)]);
}

/** Returns points on a line that all have the same distance from each other. */
export function resample(points: readonly Point[], step: number): Point[] {
  if (points.length < 2) return [...points];
  const result: Point[] = [points[0]];
  /** How far the next point is from the beginning of the current piece. */
  let next = step;
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    const length = distance(points[i - 1], points[i]);
    for (; next <= length; next += step) {
      result.push([x1 + ((x2 - x1) * next) / length, y1 + ((y2 - y1) * next) / length]);
    }
    next -= length;
  }
  const end = points[points.length - 1];
  if (distance(end, result[result.length - 1]) > step * 0.3) result.push(end);
  return result;
}
