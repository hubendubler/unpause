/** The open ride, its pauses as the rider wants them, and undo. */

import { batch, computed, signal } from '@preact/signals';
import { FitError, type FitProblem } from '../core/codec';
import { LONG_STOP, MIN_STOP, type Movement, type Pause, shorten, standstills, type Stop } from '../core/pauses';
import type { Totals } from '../core/ride';
import { indexAt } from '../core/samples';
import { engine } from '../engine/client';
import type { OpenRide } from '../engine/engine';
import { liveTotals } from '../engine/live';

/** A pause on screen. `src` is the recorded pause it comes from, or -1 if the rider added it. */
export interface Piece extends Pause {
  id: string;
  src: number;
}

export type Problem = FitProblem | 'other-device' | 'unknown';

export const ride = signal<OpenRide | null>(null);
export const pauses = signal<Piece[]>([]);
export const selected = signal<string | null>(null);
/** Set while the choice was made on the timeline or the map and not in a list. Its row can then be out of sight, so it gets a card of its own. */
export const picked = signal<{ /** A long stop that is not paused, or was not when it was picked. */ stop: Stop | null } | null>(null);
/** While this is on, the next drag over the timeline draws a pause instead of moving the view. */
export const adding = signal(false);
/** Picks a pause, a stop or nothing on the timeline or the map. */
export function pickAt(id: string | null, stop: Stop | null = null) { batch(() => { adding.value = false; selected.value = id; picked.value = id || stop ? { stop } : null; }); }
export const opening = signal<string | null>(null);
export const problem = signal<{ name: string; kind: Problem; detail?: string } | null>(null);
/** True while an edge follows the pointer, so numbers follow without easing. */
export const dragging = signal(false);

const past = signal<Piece[][]>([]), future = signal<Piece[][]>([]);
export const canUndo = computed(() => past.value.length > 0);
export const canRedo = computed(() => future.value.length > 0);

let climbed: { of: OpenRide; ascent: number } | null = null;
export const totals = computed<Totals | null>(() => {
  const r = ride.value;
  if (!r) return null;
  // On very long rides the climbing waits until the finger lets go.
  const wait = dragging.value && r.length > 100000 && climbed?.of === r;
  const t = liveTotals(r.ride, r.live, r.stored, pauses.value, wait ? climbed!.ascent : undefined);
  climbed = { of: r, ascent: t.ascent };
  return t;
});

/** Joins pauses that touch or overlap. A joined pause keeps the identity of the recorded one. */
function tidy(list: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of [...list].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = out[out.length - 1];
    if (!last || p.start > last.end) { out.push({ ...p }); continue; }
    if (p.end > last.end || p.open) { last.end = Math.max(last.end, p.end); last.open ||= p.open; last.endManual = p.endManual; }
    if (last.src < 0 && p.src >= 0) { last.src = p.src; last.id = p.id; }
  }
  return out;
}

/** `list` with one more pause. Those that it touches become one with it, all others stay as they are. */
function insert(list: Piece[], p: Piece): Piece[] {
  const near = list.filter(x => x.end >= p.start && x.start <= p.end);
  return [...list.filter(x => !near.includes(x)), ...tidy([...near, p])].sort((a, b) => a.start - b.start);
}

export const same = (a: Pause[], b: Pause[]) => a.length === b.length && a.every((p, i) => p.start === b[i].start && p.end === b[i].end);
export const changed = computed(() => !!ride.value && !same(pauses.value, ride.value.ride.recorded));

const pieces = (list: Pause[], src: number): Piece[] => list.map((p, i) => ({ ...p, src, id: i ? `${src}.${i}` : `${src}` }));
export const recordedPieces = (r: OpenRide) => r.ride.recorded.flatMap((p, i) => pieces([p], i));
export const suggestedPieces = (r: OpenRide) => r.ride.suggested.flatMap((list, i) => pieces(list, i));

export interface Group {
  src: number;
  recorded: Pause;
  suggested: Pause[];
  pieces: Piece[];
  movements: Movement[];
  /** Whether any of the movement is clearly riding. */
  sure: boolean;
  /** What the suggestion brings back, in metres. */
  metres: number;
  state: 'recorded' | 'suggested' | 'counted' | 'custom';
}

/** Metres that come back if `now` replaces the recorded pause. */
function won(r: OpenRide, recorded: Pause, now: Pause[]): number {
  const time = r.ride.samples.time, { gain } = r.live.distance, upTo = (t: number) => gain[Math.min(indexAt(time, t) + 1, gain.length - 1)];
  let at = recorded.start, sum = 0;
  for (const p of now) { if (p.start > at) sum += upTo(p.start) - upTo(at); at = Math.max(at, p.end); }
  return (sum + (at < recorded.end ? upTo(recorded.end) - upTo(at) : 0)) / 100;
}

/** Recorded pauses with movement inside. These are the ones worth a look. */
export const forgotten = computed<Group[]>(() => {
  const r = ride.value;
  if (!r) return [];
  return [...new Set(r.ride.found.map(f => f.pause))].map(src => {
    const recorded = r.ride.recorded[src], suggested = r.ride.suggested[src], own = pauses.value.filter(p => p.src === src);
    const movements = r.ride.found.filter(f => f.pause === src).map(f => f.movement), sure = movements.some(m => !m.doubt);
    return {
      src, recorded, suggested, pieces: own, movements, sure, metres: won(r, recorded, suggested),
      state: same(own, [recorded]) ? 'recorded' : sure && same(own, suggested) ? 'suggested' : !sure && same(own, shorten(recorded, movements)) ? 'counted' : 'custom',
    };
  });
});
export const others = computed(() => {
  const found = new Set(forgotten.value.map(g => g.src)), overStops = new Set(stops.value.map(q => pauseOver(q)));
  return pauses.value.filter(p => !found.has(p.src) && !overStops.has(p));
});

/** Long stops, or the parts of them, during which the timer ran on. Fixed once the ride is open. */
export const stops = computed<Stop[]>(() => {
  const r = ride.value;
  if (!r) return [];
  let left: Stop[] = r.ride.stops;
  for (const p of r.ride.suggested.flat()) {
    if (!left.some(q => p.end > q.start && p.start < q.end)) continue;
    left = left.flatMap(q => (p.end <= q.start || p.start >= q.end ? [q] : [{ start: q.start, end: p.start }, { start: p.end, end: q.end }]));
  }
  const last = r.t0 + r.length - 1;
  return left.map(q => ({ start: q.start, end: Math.min(q.end, last) })).filter(q => q.end - q.start >= LONG_STOP);
});
/** The pause that covers a stop by now, if any. */
export const pauseOver = (q: Stop, list = pauses.value) => list.find(p => p.start <= q.start + 60 && p.end >= q.end - 60);

const still = computed<Stop[]>(() => (ride.value ? standstills(ride.value.chart.levels[0]) : []));
/** Every standstill, however short, that comes within `reach` of a second. Here and in the result, seconds count from the start of the ride. */
export function stillNear(t: number, reach: number): Stop[] {
  const all = still.value;
  let lo = 0, hi = all.length;
  while (lo < hi) { const m = (lo + hi) >>> 1; if (all[m].end < t - reach) lo = m + 1; else hi = m; }
  hi = lo;
  while (hi < all.length && all[hi].start <= t + reach) hi++;
  return all.slice(lo, hi);
}

/** What the page leads with: riding during pauses, stops without one, or nothing much. */
export const lead = computed<'ridden' | 'stops' | 'none'>(() => {
  const metres = forgotten.value.reduce((a, g) => a + g.metres, 0);
  return metres >= 500 || (metres > 0 && !stops.value.length) ? 'ridden' : stops.value.length ? 'stops' : 'none';
});
/** The groups the page leads with, and the rest. */
export const mainGroups = computed(() => forgotten.value.filter(g => (lead.value === 'ridden' ? g.metres >= 250 || (g.metres > 0 && forgotten.value.length < 3) : lead.value === 'none')));
export const minorGroups = computed(() => forgotten.value.filter(g => !mainGroups.value.includes(g)));

/** A pause, or a stop without one, as a mark on the map. Times in seconds since the start. */
export interface Mark { id: string | null; stop: Stop | null; a: number; b: number; kind: 'found' | 'pause' | 'stop'; rank: number }
export const marks = computed<Mark[]>(() => {
  const r = ride.value;
  if (!r) return [];
  const main = new Set(mainGroups.value.map(g => String(g.src))), minor = new Set(minorGroups.value.map(g => String(g.src)));
  const list = pauses.value.map((p): Mark => {
    const found = main.has(p.id) || minor.has(p.id);
    return { id: p.id, stop: null, a: p.start - r.t0, b: p.end - r.t0, kind: found ? 'found' : 'pause', rank: main.has(p.id) ? 1 : found ? 2 : p.src < 0 ? 3 : 4 };
  });
  for (const q of stops.value) if (!pauseOver(q)) list.push({ id: null, stop: q, a: q.start - r.t0, b: q.end - r.t0, kind: 'stop', rank: 3 });
  return list;
});

export function commit(next: Piece[], from: Piece[] = pauses.value) {
  if (same(next, from) && next.length === from.length) { pauses.value = next; return; }
  batch(() => {
    past.value = [...past.value.slice(-199), from];
    future.value = [];
    pauses.value = next;
    if (selected.value && !next.some(p => p.id === selected.value)) selected.value = null;
  });
}

let nudged = { key: '', at: 0 };
/** Moves an edge by a few seconds. Presses in quick succession undo as one. */
export function nudge(id: string, edge: 'start' | 'end', to: number) {
  const next = moveEdge(pauses.value, id, edge, to), key = id + edge, now = performance.now();
  if (same(next, pauses.value)) return;
  if (nudged.key === key && now - nudged.at < 1200 && past.value.length) pauses.value = next;
  else commit(next);
  nudged = { key, at: now };
}

export function undo() {
  const last = past.value[past.value.length - 1];
  if (!last) return;
  nudged.key = '';
  batch(() => { future.value = [...future.value, pauses.value]; past.value = past.value.slice(0, -1); pauses.value = last; });
}

export function redo() {
  const next = future.value[future.value.length - 1];
  if (!next) return;
  batch(() => { past.value = [...past.value, pauses.value]; future.value = future.value.slice(0, -1); pauses.value = next; });
}

/** Replaces everything that stems from one recorded pause. */
function replaceSource(src: number, list: Pause[]) {
  commit(tidy([...pauses.value.filter(p => p.src !== src), ...pieces(list, src)]));
}

export function choose(g: Group, state: Group['state']) {
  const { src, recorded, suggested, movements } = g;
  replaceSource(src, state === 'recorded' ? [recorded] : state === 'counted' ? shorten(recorded, movements) : suggested);
  selected.value = pauses.value.find(p => p.src === src)?.id ?? null;
}

/** Counts movement as riding that was left out because it looked doubtful. */
export function include(src: number, movement: Movement) {
  const g = forgotten.value.find(x => x.src === src)!;
  replaceSource(src, g.pieces.flatMap(p => {
    if (movement.end <= p.start || movement.start >= p.end) return [p as Pause];
    return shorten(p, [{ ...movement, start: Math.max(movement.start, p.start), end: Math.min(movement.end, p.end) }]);
  }));
}

export function remove(id: string) { commit(pauses.value.filter(p => p.id !== id)); }

let added = 0;
export const newId = () => `new${++added}`;

/** A pause of at least `least` seconds. If it lies mostly in a recorded one, it belongs to that. */
function piece(id: string, q: Stop, least: number): Piece {
  const r = ride.value!, stop = lastClosedEnd(r), start = Math.round(Math.max(r.t0, Math.min(q.start, stop - least))), end = Math.round(Math.max(start + least, Math.min(q.end, stop)));
  return { id, src: r.ride.recorded.findIndex(p => Math.min(p.end, end) - Math.max(p.start, start) > (end - start) / 2), start, end, open: false, manual: true, endManual: true };
}

/** `base` with a new pause between two moments, and the pause that now covers them. Pauses it runs into become one with it. */
export function withNew(base: Piece[], id: string, a: number, b: number): [list: Piece[], covering: Piece] {
  const p = piece(id, { start: Math.min(a, b), end: Math.max(a, b) }, 1), list = insert(base, p);
  return [list, list.find(x => x.start <= p.start && x.end >= p.end)!];
}

/** Adds pauses and returns the one that now holds the first of them. */
export function add(...stops: Stop[]): Piece {
  const fresh = stops.map(q => piece(newId(), q, MIN_STOP));
  commit(fresh.reduce(insert, pauses.value));
  return pauses.value.find(p => p.start <= fresh[0].start && p.end >= fresh[0].end)!;
}

/** Lets the timer run through a stop again. */
export function release(q: Stop) {
  commit(tidy(pauses.value.flatMap(p => {
    if (p.end <= q.start || p.start >= q.end) return [p];
    const parts = [{ ...p, end: Math.min(p.end, q.start), open: false }, { ...p, start: Math.max(p.start, q.end) }].filter(x => x.end - x.start >= MIN_STOP);
    return parts.map((x, i) => (i ? { ...x, id: `${p.id}+` } : x));
  })));
}

/** A closed pause has to end before the ride does. */
export const lastClosedEnd = (r: OpenRide) => (pauses.value.find(p => p.open)?.start ?? r.t0 + r.length) - 1;

/** Moves one edge of a pause within `base`. Pauses it runs into become part of it. */
export function moveEdge(base: Piece[], id: string, edge: 'start' | 'end', to: number): Piece[] {
  const r = ride.value!, p = base.find(x => x.id === id);
  if (!p) return base;
  const open = base.find(x => x.open), stop = (open && open !== p ? open.start : r.t0 + r.length) - 1;
  const next = { ...p };
  if (edge === 'start') next.start = Math.round(Math.max(p.open ? r.minEnd : r.t0, Math.min(to, p.end - 1)));
  else if (!p.open) next.end = Math.round(Math.min(stop, Math.max(to, p.start + 1)));
  const rest = base.filter(x => x !== p).filter(x => x.end < next.start || x.start > next.end || x.open !== next.open);
  const swallowed = base.filter(x => x !== p && !rest.includes(x));
  for (const x of swallowed) { next.start = Math.min(next.start, x.start); next.end = Math.max(next.end, x.end); }
  return [...rest, next].sort((a, b) => a.start - b.start);
}

export function show(r: OpenRide, start: Piece[]) {
  batch(() => {
    ride.value = r;
    pauses.value = start;
    past.value = [];
    future.value = [];
    problem.value = null;
    pickAt(null);
  });
}

let ticket = 0;
/** Reads a file. Resolves to null if there is a problem, which `problem` then describes. */
export async function read(file: File): Promise<OpenRide | null> {
  const mine = ++ticket;
  const late = setTimeout(() => { if (mine === ticket) opening.value = file.name; }, 250);
  try {
    const r = await engine.open(file.name, new Uint8Array(await file.arrayBuffer()));
    if (mine !== ticket) return null;
    if (!r.ride.wahoo && !r.ride.keepsPaused) { problem.value = { name: file.name, kind: 'other-device' }; return null; }
    return r;
  } catch (e) {
    if (mine === ticket) problem.value = { name: file.name, kind: e instanceof FitError ? e.problem : 'unknown', detail: (e as Error).message };
    return null;
  } finally {
    clearTimeout(late);
    if (mine === ticket) opening.value = null;
  }
}
