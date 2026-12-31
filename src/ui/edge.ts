/** What the pointer can pull at: one end of a pause, on the timeline as well as on the map, or a new pause. */

import { batch, signal } from '@preact/signals';
import { hover, repaint } from './stage';
import { adding, commit, dragging, moveEdge, newId, pickAt, picked, type Piece, pauses, ride, same, selected, stillNear, withNew } from './store';

export type Edge = 'start' | 'end';

/** The end that is held right now, and the recorded pause it lies in, if any. */
export const held = signal<{ id: string; edge: Edge; from: number; to: number } | null>(null);

abstract class Pull {
  /** The pauses as they were. One step of undo leads back to them. */
  protected readonly base = pauses.value;
  /** Moments an end clicks into, in FIT seconds: where the rider really stopped or rode off, and where the device put them. */
  readonly marks: number[];
  /** Where the pull began, in seconds since the start. */
  abstract readonly start: number;
  private done = false;

  constructor(private readonly onDrop: () => void) {
    const { recorded, found } = ride.value!.ride;
    this.marks = [...found.flatMap(f => [f.movement.start, f.movement.end, ...f.movement.stops.flat()]), ...recorded.flatMap(p => [p.start, p.end])];
    hover.t = null;
    dragging.value = true;
    addEventListener('keydown', this.escape, true);
    repaint();
  }

  /** The pauses with the pointer at FIT second `at`. */
  protected abstract pulled(at: number): Piece[];

  /** Moves to second `t` since the start, or to a mark within `reach` seconds. */
  move(t: number, reach: number) {
    if (this.done) return;
    batch(() => {
      const next = this.pulled(this.click(t, reach));
      if (!same(next, pauses.value)) pauses.value = next;
    });
  }

  /** Second `t` as FIT second, or the closest mark within `reach`. Of the standstills, those count that are wide enough to be seen. */
  protected click(t: number, reach: number): number {
    const { t0 } = ride.value!, at = t0 + t;
    let best = at, least = reach;
    for (const m of [...this.marks, ...stillNear(t, reach).filter(q => q.end - q.start > reach / 2).flatMap(q => [t0 + q.start, t0 + q.end])]) {
      if (Math.abs(m - at) < least) { least = Math.abs(m - at); best = m; }
    }
    return best;
  }

  /** Lets go, or puts everything back as it was. */
  drop(keep: boolean) {
    if (this.done) return;
    this.done = true;
    removeEventListener('keydown', this.escape, true);
    if (keep) commit(pauses.value, this.base); else pauses.value = this.base;
    dragging.value = false;
    held.value = null;
    this.onDrop();
    repaint();
  }

  private escape = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); this.drop(false); } };
}

/** Moves one end of a pause. */
export class EdgeDrag extends Pull {
  readonly start: number;

  constructor(readonly id: string, readonly edge: Edge, onDrop: () => void) {
    super(onDrop);
    const r = ride.value!, piece = this.base.find(p => p.id === id)!, own = r.ride.recorded[piece.src];
    this.start = piece[edge] - r.t0;
    if (selected.value !== id) pickAt(id);
    held.value = { id, edge, from: (own?.start ?? piece.start) - r.t0, to: (own?.end ?? piece.end) - r.t0 };
  }

  protected pulled(at: number) { return moveEdge(this.base, this.id, this.edge, at); }
}

/** Draws a new pause, from where the pointer came down to wherever it goes. */
export class Drawing extends Pull {
  readonly start: number;
  private readonly from: number;
  private readonly id = newId();
  private readonly before = { id: selected.value, picked: picked.value };

  constructor(t: number, reach: number, onDrop: () => void) {
    super(onDrop);
    this.from = this.click(t, reach);
    this.start = t;
  }

  protected pulled(at: number) {
    const [list, { id }] = withNew(this.base, this.id, this.from, at);
    if (selected.value !== id) { selected.value = id; picked.value = { stop: null }; }
    return list;
  }

  override drop(keep: boolean) {
    super.drop(keep);
    if (keep) adding.value = false; else batch(() => { selected.value = this.before.id; picked.value = this.before.picked; });
  }
}
