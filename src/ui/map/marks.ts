/** The marks for pauses and stops on the map, and the grips at both ends of the selected pause. */

import { type Edge, held } from '../pause-drag';
import { shownPauses } from '../stage';
import { type Mark, marks, picked, selected } from '../store';
import type { Camera } from './camera';
import type { Point } from './projection';
import type { RouteView } from './route-view';

export interface PlacedMark extends Point {
  mark: Mark;
  radius: number;
  isSelected: boolean;
}

export interface Grip extends Point {
  edge: Edge;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** All positions are points on the map. They are updated whenever the map is painted. */
export class MapMarks {
  placed: PlacedMark[] = [];
  grips: Grip[] = [];
  /** The mark under the mouse. */
  hovered: Mark | null = null;

  constructor(private readonly camera: Camera) {}

  update(routeView: RouteView) {
    this.placed = this.placeMarks(routeView);
    this.grips = this.placeGrips(routeView);
  }

  findMark(point: Point, reach: number): Mark | null {
    const nearby = this.placed.filter(item => distance(item, point) < item.radius + reach);
    return closestTo(point, nearby)?.mark ?? null;
  }

  findGrip(point: Point, reach: number): Grip | null {
    return closestTo(
      point,
      this.grips.filter(grip => distance(grip, point) < reach),
    );
  }

  /**
   * Marks have the same size at every scale. If they are too close to each other, the more
   * important one is shown.
   */
  private placeMarks(routeView: RouteView): PlacedMark[] {
    const selectedStop = selected.peek() ? null : picked.peek()?.stop;
    const isSelected = ({ id, stop }: Mark) =>
      stop ? stop === selectedStop : id === selected.peek();
    const rank = (mark: Mark) => (isSelected(mark) ? 0 : mark.rank);
    const length = ({ from, to }: Mark) => to - from;
    const byImportance = [...marks.peek()].sort(
      (a, b) => rank(a) - rank(b) || length(b) - length(a),
    );

    const placed: PlacedMark[] = [];
    for (const mark of byImportance) {
      const point = routeView.pointBefore(Math.ceil(mark.from));
      if (!this.isInSight(point)) continue;
      const { radius, minDistance } = sizeOf(mark, isSelected(mark));
      if (placed.some(other => distance(other, point) < minDistance)) continue;
      placed.push({ ...point, mark, radius, isSelected: isSelected(mark) });
    }
    return placed;
  }

  private isInSight({ x, y }: Point): boolean {
    const { width, height } = this.camera;
    return x >= -16 && y >= -16 && x <= width + 16 && y <= height + 16;
  }

  private placeGrips(routeView: RouteView): Grip[] {
    const pause = shownPauses.find(({ id }) => id === selected.peek());
    if (!pause || pause.open) return [];
    const start = routeView.pointBefore(Math.ceil(pause.from));
    const end = routeView.pointAfter(Math.floor(pause.to));
    const areTooClose = distance(start, end) < 30;
    if (areTooClose && !held.peek()) return [];
    return [
      { ...start, edge: 'start' },
      { ...end, edge: 'end' },
    ];
  }
}

function sizeOf(mark: Mark, isSelected: boolean): { radius: number; minDistance: number } {
  if (isSelected) return { radius: 14, minDistance: 0 };
  const isOrdinaryPause = mark.rank > 3;
  return isOrdinaryPause ? { radius: 9, minDistance: 44 } : { radius: 12, minDistance: 24 };
}

function closestTo<T extends Point>(point: Point, items: T[]): T | null {
  const sorted = [...items].sort((a, b) => distance(a, point) - distance(b, point));
  return sorted[0] ?? null;
}
