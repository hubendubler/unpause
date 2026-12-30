/** Moving one end of a pause with the pointer, on the timeline as well as on the map. */

import { signal } from '@preact/signals';
import { hover, repaint } from './stage';
import { commit, dragging, moveEdge, pickAt, type Piece, pauses, ride, selected } from './store';

export type Edge = 'start' | 'end';

/** The end that is held right now, and the recorded pause it lies in, if any. */
export const held = signal<{ id: string; edge: Edge; from: number; to: number } | null>(null);

export class EdgeDrag {
  private readonly base: Piece[];
  /** Moments an end clicks into, in FIT seconds. */
  readonly marks: number[];
  /** Where the end was when it was taken, in seconds since the start. */
  readonly start: number;
  private done = false;

  constructor(readonly id: string, readonly edge: Edge, private readonly onDrop: () => void) {
    const r = ride.value!, piece = pauses.value.find(p => p.id === id)!;
    this.base = pauses.value;
    this.start = piece[edge] - r.t0;
    hover.t = null;
    if (selected.value !== id) pickAt(id);
    dragging.value = true;
    // Ends click into place where the rider really stopped or rode off, and where the device put them.
    this.marks = [...r.ride.found.flatMap(f => [f.movement.start, f.movement.end, ...f.movement.stops.flat()]), ...r.ride.recorded.flatMap(p => [p.start, p.end])];
    const own = r.ride.recorded[piece.src];
    held.value = { id, edge, from: (own?.start ?? piece.start) - r.t0, to: (own?.end ?? piece.end) - r.t0 };
    addEventListener('keydown', this.escape, true);
    repaint();
  }

  /** Moves the end to second `t` since the start, or to a mark within `reach` seconds. */
  move(t: number, reach: number) {
    if (this.done) return;
    const at = ride.value!.t0 + t, mark = this.marks.reduce((m, k) => (Math.abs(k - at) < Math.abs(m - at) ? k : m), Infinity);
    const next = moveEdge(this.base, this.id, this.edge, Math.abs(mark - at) < reach ? mark : at);
    const now = pauses.value.find(p => p.id === this.id), then = next.find(p => p.id === this.id);
    if (now?.start !== then?.start || now?.end !== then?.end || next.length !== pauses.value.length) pauses.value = next;
  }

  /** Lets go, or puts the end back where it was. */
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
