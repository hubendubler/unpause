/** Arms and legs. */

import { mix } from '../../src/ui/motion';
import type { Pen, Stroke } from '../drawing/pen';
import { distance, normalAt, type Point } from '../drawing/shapes';

interface Limb {
  /** The thickness at both ends. */
  from?: number;
  to?: number;
  fill?: string;
  stroke?: Stroke;
}

/** Draws a bent tube through the points, with an outline. */
export function limb(
  pen: Pen,
  points: readonly Point[],
  { from = 8, to = 6, fill = pen.colours.page, stroke = { width: 2 } }: Limb = {},
) {
  const centre = bend(points);
  const left: Point[] = [];
  const right: Point[] = [];
  centre.forEach(([x, y], i) => {
    const [nx, ny] = normalAt(centre, i);
    const half = mix(from, to, i / (centre.length - 1)) / 2;
    left.push([x + nx * half, y + ny * half]);
    right.push([x - nx * half, y - ny * half]);
  });
  pen.coverPolygon([...left, ...[...right].reverse()], fill);
  pen.curve(thinOut(left), stroke);
  pen.curve(thinOut(right), stroke);
}

/** Connects the points with a smooth curve (uniform Catmull-Rom spline). */
function bend(points: readonly Point[]): Point[] {
  const steps = 7;
  const last = points.length - 1;
  const samples = points.slice(0, last).flatMap((p1, i) => {
    const p0 = points[Math.max(0, i - 1)];
    const p2 = points[i + 1];
    const p3 = points[Math.min(last, i + 2)];
    return Array.from({ length: steps }, (_, step): Point => {
      const t = step / steps;
      const at = (axis: 0 | 1) => {
        const a = p2[axis] - p0[axis];
        const b = 2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis];
        const c = 3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis];
        return 0.5 * (2 * p1[axis] + a * t + b * t ** 2 + c * t ** 3);
      };
      return [at(0), at(1)];
    });
  });
  return [...samples, points[last]];
}

const thinOut = (line: Point[]) => line.filter((_, i) => i % 3 === 0 || i === line.length - 1);

/** The place of a knee or an elbow between two ends, for bones of these lengths. */
export function joint(a: Point, b: Point, first: number, second: number, side: 1 | -1): Point {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = distance(a, b) || 1;
  const reach = Math.min(distance(a, b), (first + second) * 0.999);
  const along = (first ** 2 - second ** 2 + reach ** 2) / (2 * reach);
  const height = Math.sqrt(Math.max(0, first ** 2 - along ** 2)) * side;
  return [a[0] + (dx * along - dy * height) / length, a[1] + (dy * along + dx * height) / length];
}
