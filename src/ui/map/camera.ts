/**
 * Decides which part of the route the map shows. The camera follows the timeline until the rider
 * moves the map. Its position is in metres from the centre of the route, like the route itself.
 */

import { signal } from '@preact/signals';
import { indexOfSecond, type RouteData, type RouteLevel } from '../../engine/route';
import { clamp, mix, prefersReducedMotion } from '../motion';
import type { Range } from '../store';
import { holdView, view } from '../view';
import type { Point } from './projection';

/** True after the rider has moved the map, until it follows the timeline again. */
export const detached = signal(false);

/** The part of the map that is covered by a card, on the left or at the bottom, in pixels. */
export const covered = signal({ left: 0, bottom: 0 });

const MAX_SCALE = 4;
/** The map always shows at least this many metres while it follows the timeline. */
const MIN_GROUND = 180;
/** Up to this number of points, the bounds of a part of the route are quick enough to calculate. */
const MAX_BOUNDS_POINTS = 1500;

interface Position extends Point {
  /** Pixels per metre. */
  scale: number;
}

export class Camera {
  /** The size of the map in pixels. */
  width = 0;
  height = 0;
  /** How much of the map is below the lower edge of the window, in pixels. */
  heightBelowWindow = 0;

  private position: Position = { x: 0, y: 0, scale: 1 };
  private route: RouteData | null = null;
  /** The view of the timeline that the camera has reacted to last. */
  private followedView: Range = { from: NaN, to: NaN };
  /** If this is true, the camera jumps to the right place instead of moving there. */
  private jumps = true;

  /** The scale to zoom to, and the place on the ground that stays at the same point of the map. */
  private zoomTarget: { scale: number; ground: Point; point: Point } | null = null;
  /** The speed after a swipe, in pixels per millisecond. */
  private drift: Point | null = null;

  get scale(): number {
    return this.position.scale;
  }

  /** The height at the bottom that cannot be seen, because it is covered or below the window. */
  get hiddenHeight(): number {
    return covered.peek().bottom + this.heightBelowWindow;
  }

  toX(x: number): number {
    return (x - this.position.x) * this.position.scale + this.width / 2;
  }

  toY(y: number): number {
    return (y - this.position.y) * this.position.scale + this.height / 2;
  }

  /** Returns the place on the ground that is at a point of the map. */
  toGround({ x, y }: Point): Point {
    return {
      x: this.position.x + (x - this.width / 2) / this.position.scale,
      y: this.position.y + (y - this.height / 2) / this.position.scale,
    };
  }

  get centre(): Point {
    return this.position;
  }

  setRoute(route: RouteData) {
    this.route = route;
    this.followedView = { from: NaN, to: NaN };
    this.jumps = true;
  }

  /** Makes the camera jump the next time that it follows the timeline. */
  jump() {
    if (!detached.peek()) this.jumps = true;
  }

  // --- moving by hand ----------------------------------------------------------------------------

  /** Stops following the timeline. */
  detach() {
    holdView();
    this.followedView = { ...view };
    this.stop();
    detached.value = true;
  }

  /** Follows the timeline again. */
  attach() {
    this.stop();
    detached.value = false;
  }

  /** Stops zooming and drifting. */
  stop() {
    this.zoomTarget = null;
    this.drift = null;
  }

  zoomAt(factor: number, point: Point) {
    const scale = this.clampScale((this.zoomTarget?.scale ?? this.scale) * factor);
    const ground = this.toGround(point);
    this.detach();
    this.zoomTarget = { scale, ground, point };
  }

  /** Zooms in the middle of the part of the map that is not covered. */
  zoomAtCentre(factor: number) {
    const x = (this.width + covered.peek().left) / 2;
    const y = (this.height - this.hiddenHeight) / 2;
    this.zoomAt(factor, { x, y });
  }

  /** Moves the map so that a place on the ground is at a certain point. */
  place(ground: Point, point: Point, scale = this.scale) {
    this.position = {
      scale,
      x: ground.x - (point.x - this.width / 2) / scale,
      y: ground.y - (point.y - this.height / 2) / scale,
    };
  }

  moveBy(pixels: Point) {
    const { x, y, scale } = this.position;
    this.position = { scale, x: x + pixels.x / scale, y: y + pixels.y / scale };
  }

  startDrift(speed: Point) {
    if (!prefersReducedMotion()) this.drift = speed;
  }

  clampScale(scale: number): number {
    const { halfWidth, halfHeight } = this.route!;
    const wholeRoute = Math.min(
      MAX_SCALE,
      this.width / (2 * halfWidth),
      this.height / (2 * halfHeight),
    );
    return clamp(scale, 0.6 * wholeRoute, MAX_SCALE);
  }

  // --- animation ---------------------------------------------------------------------------------

  /** Moves on by some milliseconds. Returns whether there is still a way to go. */
  step(elapsed: number): boolean {
    const hasViewChanged = view.from !== this.followedView.from || view.to !== this.followedView.to;
    if (hasViewChanged) {
      this.followedView = { ...view };
      this.attach();
    }
    if (!detached.peek()) return this.followTimeline(elapsed);
    if (this.zoomTarget) return this.continueZoom(elapsed);
    if (this.drift) return this.continueDrift(elapsed);
    return false;
  }

  private followTimeline(elapsed: number): boolean {
    const target = this.fit(view);
    if (this.jumps || prefersReducedMotion()) {
      this.position = target;
      this.jumps = false;
      return false;
    }

    // Metres per pixel change evenly on the way. The centre moves in step with them, so the route
    // stays in sight.
    const { x, y, scale } = this.position;
    const share = 1 - Math.exp(-elapsed / 105);
    const start = 1 / scale;
    const end = 1 / target.scale;
    const next = start * (end / start) ** share;
    const isOnlyMoving = Math.abs(end - start) < 0.002 * start;
    const moveShare = isOnlyMoving ? share : (next - start) / (end - start);
    this.position = {
      x: mix(x, target.x, moveShare),
      y: mix(y, target.y, moveShare),
      scale: 1 / next,
    };

    const { x: nextX, y: nextY } = this.position;
    const pixelsLeft = Math.hypot(target.x - nextX, target.y - nextY) * target.scale;
    const hasArrived = pixelsLeft < 0.3 && Math.abs(end / next - 1) < 0.001;
    if (hasArrived) this.position = target;
    return !hasArrived;
  }

  private continueZoom(elapsed: number): boolean {
    const { scale: target, ground, point } = this.zoomTarget!;
    const share = prefersReducedMotion() ? 1 : 1 - Math.exp(-elapsed / 60);
    let scale = this.scale * (target / this.scale) ** share;
    const hasArrived = Math.abs(target / scale - 1) < 0.001;
    if (hasArrived) {
      scale = target;
      this.zoomTarget = null;
    }
    this.place(ground, point, scale);
    return !hasArrived;
  }

  private continueDrift(elapsed: number): boolean {
    const { x, y } = this.drift!;
    this.moveBy({ x: -x * elapsed, y: -y * elapsed });
    const slowdown = 0.996 ** elapsed;
    const isSlow = Math.hypot(x * slowdown, y * slowdown) < 0.015;
    this.drift = isSlow ? null : { x: x * slowdown, y: y * slowdown };
    return !isSlow;
  }

  // --- fitting a part of the ride into the map ---------------------------------------------------

  private fit(range: Range): Position {
    const { west, east, north, south } = this.findBounds(range);
    // The marks need space on all sides, and the buttons on the right. A small map gets smaller
    // margins.
    const card = covered.peek().left;
    const marginScale = Math.min(1, (this.width - card) / 340);
    const left = card + 36 * marginScale;
    const right = 62 * marginScale;
    const bottom = this.hiddenHeight;
    const height = this.height - bottom;
    const margin = Math.min(48, height * 0.16);
    const scale = Math.min(
      MAX_SCALE,
      (this.width - left - right) / Math.max(MIN_GROUND, east - west),
      (height - 2 * margin) / Math.max(MIN_GROUND, south - north),
    );
    return {
      x: (west + east) / 2 - (left - right) / 2 / scale,
      y: (north + south) / 2 + bottom / 2 / scale,
      scale,
    };
  }

  private findBounds({ from, to }: Range) {
    const { x, y, levels } = this.route!;
    const pointsIn = ({ seconds }: RouteLevel) =>
      seconds.subarray(indexOfSecond(seconds, from), indexOfSecond(seconds, to));
    const level = levels.find(item => pointsIn(item).length <= MAX_BOUNDS_POINTS);
    const points = pointsIn(level ?? levels[levels.length - 1]);

    // A coarse level may leave out the first and the last point.
    const all = levels[0].seconds;
    const first = all[Math.min(all.length - 1, indexOfSecond(all, from))];
    const last = all[Math.max(0, indexOfSecond(all, to) - 1)];
    const bounds = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (const second of [first, last, ...points]) {
      bounds.west = Math.min(bounds.west, x[second]);
      bounds.east = Math.max(bounds.east, x[second]);
      bounds.north = Math.min(bounds.north, y[second]);
      bounds.south = Math.max(bounds.south, y[second]);
    }
    return bounds;
  }
}
