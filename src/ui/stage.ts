/**
 * What the canvases show right now: the visible stretch of time and the pauses, both possibly in motion.
 * The store holds where things are; the stage holds where they appear.
 */

import { effect, signal } from '@preact/signals';
import type { Totals } from '../core/ride';
import type { OpenRide } from '../engine/engine';
import {
  animate,
  clamp,
  easeInOut,
  easeOut,
  flight,
  invalidate,
  mix,
  type Painter,
  prefersReducedMotion,
} from './motion';
import { add } from './edit';
import { dragging, type Piece, pauses, ride, totals } from './store';

/** Visible stretch, in seconds since the start of the ride. */
export const view = { from: 0, to: 1 };
export const hover: { t: number | null } = { t: null };

/** A pause as drawn. */
export interface Cover {
  id: string;
  a: number;
  b: number;
  open: boolean;
  alpha: number;
}
export let covers: Cover[] = [];
export const shown = signal<Totals | null>(null);
/** Seconds visible on screen, for the zoom buttons. */
export const zoomed = signal(false);

let known: { covers: Cover[]; list: [number, number][] } | null = null;
/** Stretches the recording had as paused and the ride now counts. Worked out once per change. */
export function recovered(): [from: number, to: number][] {
  if (known?.covers === covers) return known.list;
  const r = ride.peek(),
    list: [number, number][] = [],
    solid = covers.filter(c => c.alpha > 0.5).sort((a, b) => a.a - b.a);
  let k = 0;
  for (const p of r?.ride.recorded ?? []) {
    const end = p.end - r!.t0;
    let at = p.start - r!.t0;
    while (k && solid[k - 1].b > at) k--;
    while (k < solid.length && solid[k].b <= at) k++;
    for (; k < solid.length && solid[k].a < end; k++) {
      if (solid[k].a > at) list.push([at, solid[k].a]);
      at = Math.max(at, solid[k].b);
    }
    if (at < end) list.push([at, end]);
  }
  known = { covers, list };
  return list;
}

let active: { covers: Cover[]; list: [number, number][] } | null = null;
/** Stretches between the pauses as they appear right now. */
export function ridden(): [from: number, to: number][] {
  if (active?.covers === covers) return active.list;
  const length = ride.peek()?.length ?? 0,
    list: [number, number][] = [];
  let at = 0;
  for (const c of covers.filter(c => c.alpha > 0.5).sort((a, b) => a.a - b.a)) {
    if (c.a > at) list.push([at, c.a]);
    at = Math.max(at, c.b);
  }
  if (at < length) list.push([at, length]);
  active = { covers, list };
  return list;
}

/** Whether timeline and map fill the page. */
export const wide = signal(false);

const painters = new Set<Painter>();
export const addPainter = (p: Painter) => {
  painters.add(p);
  invalidate(p);
  return () => {
    painters.delete(p);
  };
};
/** Counts the changes on stage. */
export let edition = 0;
export const repaint = () => {
  edition++;
  painters.forEach(invalidate);
};
/** Marks the spot under the pointer. This is no new edition: the mark is drawn over the finished picture. */
export const point = (t: number | null) => {
  hover.t = t;
  painters.forEach(invalidate);
};

export const MIN_SPAN = 20;
const padding = (r: OpenRide) => Math.max(4, r.length * 0.012);
export const limits = () => {
  const r = ride.value;
  return r ? { lo: -padding(r), hi: r.length + padding(r) } : { lo: 0, hi: 1 };
};

let stopView = () => {},
  stopCovers = () => {};

export function setView(from: number, to: number) {
  const { lo, hi } = limits(),
    span = clamp(to - from, Math.min(MIN_SPAN, hi - lo), hi - lo);
  const mid = (from + to) / 2;
  from = clamp(mid - span / 2, lo, hi - span);
  view.from = from;
  view.to = from + span;
  const z = span < (hi - lo) * 0.98;
  if (z !== zoomed.peek()) zoomed.value = z;
  repaint();
}

export function holdView() {
  stopView();
  stopView = () => {};
}

/** Travels to a stretch of time. Far trips zoom out on the way, so that one sees where they lead. */
export function glide(from: number, to: number, ms?: number) {
  holdView();
  const { lo, hi } = limits(),
    span = clamp(to - from, Math.min(MIN_SPAN, hi - lo), hi - lo);
  const mid = clamp((from + to) / 2, lo + span / 2, hi - span / 2);
  if (prefersReducedMotion()) {
    setView(mid - span / 2, mid + span / 2);
    return;
  }
  const mid0 = (view.from + view.to) / 2,
    trip = flight(view.to - view.from, span, mid - mid0),
    time = ms ?? clamp(260 + trip.length * 110, 300, 1200);
  let t0 = -1;
  stopView = animate(now => {
    if (t0 < 0) t0 = now;
    const x = Math.min(1, (now - t0) / time),
      [k, s] = trip.at(easeInOut(x)),
      m = mix(mid0, mid, k);
    if (x === 1) setView(mid - span / 2, mid + span / 2);
    else setView(m - s / 2, m + s / 2);
    return x < 1;
  });
}

let aim: { from: number; to: number } | null = null;
/** Zooms around a point of the view, `at` between 0 and 1. Steps of a wheel melt into one movement. */
export function wheelZoom(factor: number, at: number) {
  const { lo, hi } = limits(),
    now = aim ?? view,
    anchor = view.from + (view.to - view.from) * at;
  const span = clamp((now.to - now.from) * factor, Math.min(MIN_SPAN, hi - lo), hi - lo),
    from = clamp(anchor - span * at, lo, hi - span);
  const goal = { from, to: from + span };
  if (prefersReducedMotion()) {
    setView(goal.from, goal.to);
    return;
  }
  if (aim) {
    aim = goal;
    return;
  }
  holdView();
  aim = goal;
  let last = -1;
  const run = animate(t => {
    if (!aim) return false;
    const k = 1 - Math.exp(-(last < 0 ? 16 : Math.min(50, t - last)) / 55);
    last = t;
    setView(mix(view.from, aim.from, k), mix(view.to, aim.to, k));
    if (Math.abs(view.from - aim.from) + Math.abs(view.to - aim.to) > (aim.to - aim.from) * 0.001)
      return true;
    setView(aim.from, aim.to);
    aim = null;
    return false;
  });
  stopView = () => {
    run();
    aim = null;
  };
}

/** Coasts on after a swipe. `v` is in seconds per millisecond. */
export function coast(v: number) {
  holdView();
  if (prefersReducedMotion()) return;
  let last = -1;
  stopView = animate(now => {
    if (last >= 0) {
      const dt = Math.min(40, now - last),
        before = view.from;
      setView(view.from + v * dt, view.to + v * dt);
      if (view.from === before) return false;
      v *= 0.9965 ** dt;
    }
    last = now;
    return Math.abs(v) > (view.to - view.from) * 0.00002;
  });
}

const asCovers = (r: OpenRide, list: Piece[]): Cover[] =>
  list.map(p => ({ id: p.id, a: p.start - r.t0, b: p.end - r.t0, open: p.open, alpha: 1 }));
let pace = 420;
/** How long the next change of pauses takes to play. */
export const setPace = (ms: number) => {
  pace = ms;
};

function play(r: OpenRide, list: Piece[], sums: Totals) {
  stopCovers();
  stopCovers = () => {};
  const goal = asCovers(r, list),
    first = shown.peek();
  if (dragging.peek() || prefersReducedMotion() || !first) {
    covers = goal;
    shown.value = sums;
    repaint();
    return;
  }
  const from = new Map(covers.map(c => [c.id, { ...c }])),
    to = new Map(goal.map(c => [c.id, c])),
    ms = pace;
  pace = 420;
  const all = [...new Set([...from.keys(), ...to.keys()])].map(id => {
    const g = to.get(id),
      f = from.get(id);
    // New pauses fade in where they are; removed ones close up towards their start.
    return {
      id,
      open: (g ?? f)!.open,
      f: f ?? { ...g!, alpha: 0 },
      g: g ?? { ...f!, b: f!.a, alpha: 0 },
    };
  });
  let t0 = -1;
  stopCovers = animate(now => {
    if (t0 < 0) t0 = now;
    const x = Math.min(1, (now - t0) / ms),
      e = easeOut(x);
    covers =
      x === 1
        ? goal
        : all.map(c => ({
            id: c.id,
            open: c.open,
            a: mix(c.f.a, c.g.a, e),
            b: mix(c.f.b, c.g.b, e),
            alpha: mix(c.f.alpha, c.g.alpha, e),
          }));
    shown.value =
      x === 1
        ? sums
        : {
            distance: mix(first.distance, sums.distance, e),
            timer: Math.round(mix(first.timer, sums.timer, e)),
            elapsed: Math.round(mix(first.elapsed, sums.elapsed, e)),
            calories: Math.round(mix(first.calories, sums.calories, e)),
            ascent: Math.round(mix(first.ascent, sums.ascent, e)),
          };
    repaint();
    return x < 1;
  });
}

/** Puts a ride on the stage without any motion. */
export function reset(r: OpenRide, list: Piece[], sums: Totals) {
  stopCovers();
  holdView();
  covers = asCovers(r, list);
  shown.value = sums;
  hover.t = null;
}

let staged: OpenRide | null = null;
effect(() => {
  const r = ride.value,
    list = pauses.value,
    sums = totals.value;
  if (!r || !sums) {
    staged = null;
    return;
  }
  if (r !== staged) {
    staged = r;
    reset(r, list, sums);
    const { lo, hi } = limits();
    setView(lo, hi);
    return;
  }
  play(r, list, sums);
});

/** Adds a pause of a handy size around a second of the ride, to be adjusted from there. It keeps clear of the pauses in view. */
export function addAround(t: number): Piece {
  const { t0 } = ride.peek()!,
    far = (q: number[]) => Math.max(q[0] - t, t - q[1], 0);
  const room = ridden()
    .map(([a, b]) => [Math.max(a, view.from), Math.min(b, view.to)])
    .filter(([a, b]) => b - a > 12)
    .sort((p, q) => far(p) - far(q))[0] ?? [view.from, view.to];
  const half = Math.min(clamp((view.to - view.from) * 0.1, 5, 300), (room[1] - room[0]) * 0.4),
    at = t0 + clamp(t, room[0] + half * 1.2, room[1] - half * 1.2);
  return add({ start: at - half, end: at + half });
}

/** Shows a pause with some riding on both sides. */
export function focus(a: number, b: number, ms?: number) {
  const around = Math.max(45, (b - a) * 0.28);
  glide(a - around, b + around, ms);
}
export const showAll = () => {
  const { lo, hi } = limits();
  glide(lo, hi);
};
export function zoom(factor: number, at = 0.5) {
  const span = view.to - view.from,
    t = view.from + span * at,
    s = span * factor;
  glide(t - s * at, t + s * (1 - at), 260);
}
