/** Lists of points for the pen. */

export type Point = readonly [x: number, y: number];

const shapes = new Map<string, Point[]>();

/** Reads points that are written like in SVG: '0,0 10,5 20,0'. */
export function shape(text: string): readonly Point[] {
  let points = shapes.get(text);
  if (!points) {
    points = text.split(' ').map(parsePoint);
    shapes.set(text, points);
  }
  return points;
}

function parsePoint(text: string): Point {
  const [x, y] = text.split(',').map(Number);
  return [x, y];
}

export function rectangle(left: number, top: number, right: number, bottom: number): Point[] {
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
}

export function roundedBox(
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 5,
): Point[] {
  const r = Math.min(radius, width / 2, height / 2);
  const right = x + width;
  const bottom = y + height;
  const middleX = x + width / 2;
  const middleY = y + height / 2;
  /** Distance of the rounded corner from the sides. */
  const k = r * 0.3;
  return [
    ...([
      [x + r, y],
      [middleX, y],
      [right - r, y],
      [right - k, y + k],
    ] as Point[]),
    ...([
      [right, y + r],
      [right, middleY],
      [right, bottom - r],
      [right - k, bottom - k],
    ] as Point[]),
    ...([
      [right - r, bottom],
      [middleX, bottom],
      [x + r, bottom],
      [x + k, bottom - k],
    ] as Point[]),
    ...([
      [x, bottom - r],
      [x, middleY],
      [x, y + r],
      [x + k, y + k],
    ] as Point[]),
  ];
}

/** `start` is the angle of the first point. All angles are in radians. */
export function ellipse(
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle = 0,
  start = 0,
): Point[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return Array.from({ length: 10 }, (_, i): Point => {
    const a = start + (i / 10) * 2 * Math.PI;
    const px = rx * Math.cos(a);
    const py = ry * Math.sin(a);
    return [x + px * cos - py * sin, y + px * sin + py * cos];
  });
}

export const circle = (x: number, y: number, radius: number) => ellipse(x, y, radius, radius);

/** A point between two others. `share` is 0 at the first one and 1 at the second one. */
export const between = ([ax, ay]: Point, [bx, by]: Point, share: number): Point => [
  ax + (bx - ax) * share,
  ay + (by - ay) * share,
];

export const add = ([ax, ay]: Point, [bx, by]: Point): Point => [ax + bx, ay + by];

/** The same shape at another place. */
export const move = (points: readonly Point[], by: Point) => points.map(point => add(point, by));

/** Every point of every line needs this, and it is faster than `Math.hypot`. */
export const distance = (a: Point, b: Point) => Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);

/** The direction to the side of a line at one of its points, with the length 1. */
export function normalAt(line: readonly Point[], i: number): Point {
  const before = line[Math.max(0, i - 1)];
  const after = line[Math.min(line.length - 1, i + 1)];
  const length = distance(before, after) || 1;
  return [(before[1] - after[1]) / length, (after[0] - before[0]) / length];
}
