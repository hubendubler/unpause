/** Draws the speed curve with as many points as the screen can show. */

import { mix } from './motion';

/** Converts a value to a position on screen. */
type Scale = (value: number) => number;

/** A level is detailed enough if its points are at most this many pixels apart. */
const MAX_DISTANCE = 1.7;

/** Creates the curve between two times, as a line and as the area below it. */
export function createCurve(
  levels: Float32Array[],
  from: number,
  to: number,
  toX: Scale,
  toY: Scale,
): { line: Path2D; area: Path2D } {
  const secondsPerPixel = 1 / (toX(1) - toX(0));
  const { level, blend } = chooseLevel(levels.length, secondsPerPixel);
  const speeds = levels[level];
  const coarser = levels[level + 1];

  const secondsPerPoint = 2 ** level;
  const first = Math.max(0, Math.floor(from / secondsPerPoint) - 1);
  const last = Math.min(speeds.length - 1, Math.ceil(to / secondsPerPoint) + 1);
  const xOf = (point: number) => toX((point + 0.5) * secondsPerPoint);

  const line = new Path2D();
  for (let point = first; point <= last; point++) {
    const speed =
      blend > 0 ? mix(speeds[point], interpolate(coarser, point), blend) : speeds[point];
    line.lineTo(xOf(point), toY(speed));
  }

  const area = new Path2D(line);
  area.lineTo(xOf(last), toY(0));
  area.lineTo(xOf(first), toY(0));
  area.closePath();
  return { line, area };
}

/**
 * Finds the level with a point for almost every pixel. In level n, there is one point for 2ⁿ
 * seconds. The curve gradually blends into the next level while zooming out. Otherwise it would
 * jump when the level changes.
 */
export function chooseLevel(
  levelCount: number,
  secondsPerPixel: number,
): { level: number; blend: number } {
  const exactLevel = Math.log2(Math.max(1, secondsPerPixel * MAX_DISTANCE));
  const level = Math.min(Math.floor(exactLevel), levelCount - 1);
  const hasNext = level < levelCount - 1;
  return { level, blend: hasNext ? exactLevel - level : 0 };
}

/**
 * The value of the next level at the position of a point. The two nearest points of that level
 * count three to one.
 */
function interpolate(coarser: Float32Array, point: number): number {
  const nearest = point >> 1;
  const isRightOfNearest = point % 2 === 1;
  const neighbour = isRightOfNearest
    ? Math.min(nearest + 1, coarser.length - 1)
    : Math.max(nearest - 1, 0);
  return 0.75 * coarser[nearest] + 0.25 * coarser[neighbour];
}
