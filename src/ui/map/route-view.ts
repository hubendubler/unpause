/**
 * The route as the camera sees it: where the rider was at a certain time, and when at a certain
 * place.
 */

import { BOX_SIZE, indexOfSecond, type RouteData, type RouteLevel } from '../../engine/route';
import { clamp } from '../motion';
import { ridingRanges } from '../stage';
import type { Camera } from './camera';
import type { Point } from './projection';

/** An area on the ground, in metres from the centre of the route. */
interface Area {
  west: number;
  north: number;
  east: number;
  south: number;
}

export class RouteView {
  constructor(
    readonly route: RouteData,
    private readonly camera: Camera,
  ) {}

  // --- from a time to a place --------------------------------------------------------------------

  /** The last known position before a second of the ride, as a point on the map. */
  pointBefore(second: number): Point {
    const { seconds } = this.route.levels[0];
    return this.toPoint(seconds[Math.max(0, indexOfSecond(seconds, second) - 1)]);
  }

  /** The first known position from a second of the ride on. */
  pointAfter(second: number): Point {
    const { seconds } = this.route.levels[0];
    return this.toPoint(seconds[Math.min(seconds.length - 1, indexOfSecond(seconds, second))]);
  }

  get start(): Point {
    return this.pointAfter(0);
  }

  get end(): Point {
    return this.pointBefore(Infinity);
  }

  private toPoint(second: number): Point {
    const { x, y } = this.route;
    return { x: this.camera.toX(x[second]), y: this.camera.toY(y[second]) };
  }

  /** Adds the route between two seconds to a path. Parts that are out of sight are left out. */
  trace(path: Path2D, from: number, to: number) {
    const { route, camera } = this;
    const all = route.levels[0].seconds;
    const firstIndex = indexOfSecond(all, from);
    const lastIndex = indexOfSecond(all, to) - 1;
    if (lastIndex < firstIndex) return;
    const first = all[firstIndex];
    const last = all[lastIndex];

    let isDrawing = false;
    const lineTo = (second: number) => {
      const x = camera.toX(route.x[second]);
      const y = camera.toY(route.y[second]);
      if (isDrawing) path.lineTo(x, y);
      else path.moveTo(x, y);
      isDrawing = true;
    };

    const { seconds, boxes } = this.chooseLevel();
    const visible = this.visibleArea();
    const end = indexOfSecond(seconds, last);
    let i = indexOfSecond(seconds, first + 1);
    lineTo(first);
    while (i < end) {
      const isWholeBox = i % BOX_SIZE === 0 && i + BOX_SIZE <= end;
      if (isWholeBox && isOutside(boxes, i / BOX_SIZE, visible)) {
        if (isDrawing) lineTo(seconds[i]);
        isDrawing = false;
        i += BOX_SIZE;
        lineTo(seconds[i - 1]);
      } else {
        lineTo(seconds[i]);
        i++;
      }
    }
    lineTo(last);
  }

  // --- from a place to a time --------------------------------------------------------------------

  /**
   * Returns when the rider passed closest to a point, or null if the route is more than `reach`
   * pixels away.
   */
  secondAt(point: Point, reach: number): number | null {
    const { x, y } = this.route;
    const { seconds, boxes } = this.chooseLevel();
    const ground = this.camera.toGround(point);
    const maxDistance = reach / this.camera.scale;
    const nearby = {
      west: ground.x - maxDistance,
      north: ground.y - maxDistance,
      east: ground.x + maxDistance,
      south: ground.y + maxDistance,
    };

    let leastSquare = maxDistance * maxDistance;
    let closest: number | null = null;
    for (const { from, to } of ridingRanges()) {
      const end = indexOfSecond(seconds, to);
      let i = indexOfSecond(seconds, from);
      while (i < end) {
        if (i % BOX_SIZE === 0 && isOutside(boxes, i / BOX_SIZE, nearby)) {
          i += BOX_SIZE;
          continue;
        }
        const second = seconds[i];
        const next = i + 1 < end ? seconds[i + 1] : second;
        const { share, square } = closestOnLine(
          ground,
          { x: x[second], y: y[second] },
          { x: x[next], y: y[next] },
        );
        if (square < leastSquare) {
          leastSquare = square;
          closest = second + share * (next - second);
        }
        i++;
      }
    }
    return closest;
  }

  /**
   * Returns when the rider was closest to a point, but only looks along the route from a certain
   * second on, in both directions. While the end of a pause is dragged, it does not jump to another
   * lap this way.
   */
  secondAlongRoute(point: Point, startSecond: number): number {
    const { x, y, levels } = this.route;
    const level = Math.max(1, levels.indexOf(this.chooseLevel()));
    const { seconds } = levels[level] ?? levels[0];
    const ground = this.camera.toGround(point);
    const distanceTo = (second: number) => Math.hypot(x[second] - ground.x, y[second] - ground.y);

    const start = Math.min(seconds.length - 1, indexOfSecond(seconds, startSecond));
    let closest = seconds[start];
    let leastDistance = distanceTo(closest);
    const searchedLength = leastDistance * 3 + 90 / this.camera.scale;
    for (const direction of [-1, 1]) {
      let length = 0;
      let i = start + direction;
      while (i >= 0 && i < seconds.length && length < searchedLength) {
        const second = seconds[i];
        const previous = seconds[i - direction];
        length += Math.hypot(x[second] - x[previous], y[second] - y[previous]);
        const distance = distanceTo(second);
        if (distance < leastDistance) {
          leastDistance = distance;
          closest = second;
        }
        i += direction;
      }
    }
    return closest;
  }

  // --- helpers -----------------------------------------------------------------------------------

  /** The coarsest level whose points are at most two pixels apart. */
  private chooseLevel(): RouteLevel {
    const { levels } = this.route;
    const detailed = levels.filter(({ gap }) => gap * this.camera.scale <= 2);
    return detailed[detailed.length - 1] ?? levels[0];
  }

  /** The area that the map shows, with a small margin for the width of the line. */
  private visibleArea(): Area {
    const margin = 12;
    const { width, height, scale, centre } = this.camera;
    const halfWidth = (width / 2 + margin) / scale;
    const halfHeight = (height / 2 + margin) / scale;
    return {
      west: centre.x - halfWidth,
      north: centre.y - halfHeight,
      east: centre.x + halfWidth,
      south: centre.y + halfHeight,
    };
  }
}

function isOutside(boxes: Float32Array, index: number, { west, north, east, south }: Area) {
  const i = index * 4;
  return boxes[i] > east || boxes[i + 1] > south || boxes[i + 2] < west || boxes[i + 3] < north;
}

/**
 * Finds the place on a line that is closest to a point. `share` is 0 at the start of the line and 1
 * at its end.
 */
function closestOnLine(point: Point, start: Point, end: Point): { share: number; square: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const squaredLength = dx * dx + dy * dy;
  const projection = (point.x - start.x) * dx + (point.y - start.y) * dy;
  const share = squaredLength ? clamp(projection / squaredLength, 0, 1) : 0;
  const distanceX = start.x + share * dx - point.x;
  const distanceY = start.y + share * dy - point.y;
  return { share, square: distanceX ** 2 + distanceY ** 2 };
}
