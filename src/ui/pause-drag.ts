/** Dragging a pause: one of its ends, on the timeline or the map, or a new pause on the timeline. */

import { batch, signal } from '@preact/signals';
import { commit, moveEdge, newId, withNew } from './edit';
import { hover, repaint } from './stage';
import {
  adding,
  dragging,
  haveSameTimes,
  pauses,
  pickAt,
  picked,
  type Piece,
  ride,
  selected,
  stillNear,
} from './store';

export type Edge = 'start' | 'end';

/** The end that is being dragged, and the recorded pause around it in seconds since the start of the ride. */
export const held = signal<{ id: string; edge: Edge; from: number; to: number } | null>(null);

/** Times are in FIT seconds, unless they are called `second`: those count from the start of the ride. */
abstract class PauseDrag {
  /** Where the drag began. */
  abstract readonly startSecond: number;
  /** Times at which the rider stopped or rode off, and the ends of the recorded pauses. */
  readonly snapTimes: number[];
  protected readonly pausesBefore = pauses.value;
  private isFinished = false;

  constructor(private readonly onFinish: () => void) {
    const { recorded, found } = ride.value!.ride;
    const movements = found.map(({ movement }) => movement);
    this.snapTimes = [
      ...movements.flatMap(({ start, end, stops }) => [start, end, ...stops.flat()]),
      ...recorded.flatMap(({ start, end }) => [start, end]),
    ];
    hover.t = null;
    dragging.value = true;
    addEventListener('keydown', this.cancelOnEscape, true);
    repaint();
  }

  /** The list of pauses with the pointer at this time. */
  protected abstract pausesAt(time: number): Piece[];

  /** Follows the pointer. If a snap time is at most `reach` seconds away, it is used instead. */
  move(second: number, reach: number) {
    if (this.isFinished) return;
    batch(() => {
      const next = this.pausesAt(this.snap(second, reach));
      if (!haveSameTimes(next, pauses.value)) pauses.value = next;
    });
  }

  /** Ends the drag. The pauses either stay as they are now or go back to what they were before. */
  finish(keep: boolean) {
    if (this.isFinished) return;
    this.isFinished = true;
    removeEventListener('keydown', this.cancelOnEscape, true);
    if (keep) commit(pauses.value, this.pausesBefore);
    else pauses.value = this.pausesBefore;
    dragging.value = false;
    held.value = null;
    this.onFinish();
    repaint();
  }

  /** Returns the time for a second of the ride, or the closest snap time within reach. */
  protected snap(second: number, reach: number): number {
    const { t0 } = ride.value!;
    const time = t0 + second;
    // Standstills only count if they are wide enough to be seen.
    const standstills = stillNear(second, reach).filter(
      ({ start, end }) => end - start > reach / 2,
    );
    const candidates = [
      ...this.snapTimes,
      ...standstills.flatMap(({ start, end }) => [t0 + start, t0 + end]),
    ];

    let closest = time;
    let leastDistance = reach;
    for (const candidate of candidates) {
      const distance = Math.abs(candidate - time);
      if (distance < leastDistance) {
        leastDistance = distance;
        closest = candidate;
      }
    }
    return closest;
  }

  private readonly cancelOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    this.finish(false);
  };
}

/** Moves one end of a pause. */
export class EdgeDrag extends PauseDrag {
  readonly startSecond: number;

  constructor(
    readonly id: string,
    readonly edge: Edge,
    onFinish: () => void,
  ) {
    super(onFinish);
    const {
      t0,
      ride: { recorded },
    } = ride.value!;
    const pause = this.pausesBefore.find(item => item.id === id)!;
    const around = recorded[pause.src] ?? pause;
    this.startSecond = pause[edge] - t0;
    if (selected.value !== id) pickAt(id);
    held.value = { id, edge, from: around.start - t0, to: around.end - t0 };
  }

  protected pausesAt(time: number) {
    return moveEdge(this.pausesBefore, this.id, this.edge, time);
  }
}

/** Adds a pause between the place where the drag began and the pointer. */
export class NewPauseDrag extends PauseDrag {
  private readonly id = newId();
  private readonly startTime: number;
  private readonly selectionBefore = { selected: selected.value, picked: picked.value };

  constructor(
    readonly startSecond: number,
    reach: number,
    onFinish: () => void,
  ) {
    super(onFinish);
    this.startTime = this.snap(startSecond, reach);
  }

  protected pausesAt(time: number) {
    const [list, covering] = withNew(this.pausesBefore, this.id, this.startTime, time);
    if (selected.value !== covering.id) {
      selected.value = covering.id;
      picked.value = { stop: null };
    }
    return list;
  }

  override finish(keep: boolean) {
    super.finish(keep);
    batch(() => {
      if (keep) {
        adding.value = false;
      } else {
        selected.value = this.selectionBefore.selected;
        picked.value = this.selectionBefore.picked;
      }
    });
  }
}
