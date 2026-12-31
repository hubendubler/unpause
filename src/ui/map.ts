/** The route as a map. It follows the timeline, can be moved and zoomed by hand, and lets pauses be picked and dragged along the way. */

import { effect, signal } from '@preact/signals';
import type { OpenRide } from '../engine/engine';
import { BOX, type RouteLevel } from '../engine/route';
import type { Backdrop } from './backdrop';
import { clock, miles, short, speed, speedUnit, when } from './format';
import { clamp, invalidate, mix, type Painter, prefersReducedMotion } from './motion';
import { interrupt } from './opening';
import { type Edge, EdgeDrag, held } from './pause-drag';
import {
  addPainter,
  covers,
  focus,
  glide,
  holdView,
  hover,
  point,
  recovered,
  repaint,
  ridden,
  view,
  wide,
  zoomed,
} from './stage';
import { dragging, type Mark, marks, pickAt, picked, ride, selected } from './store';
import { YELLOW } from './timeline';
import { wheelFactor } from './wheel';

interface Point {
  x: number;
  y: number;
}
interface Camera extends Point {
  /** Pixels per metre. */ s: number;
}

const FONT = '"Sofia Sans", system-ui, sans-serif';
const MAX_SCALE = 4,
  LEAST_VIEW = 180; // px per metre; metres shown at least when following the timeline
const EARTH = 6371008.8;

/** True while the map shows something else than the timeline because someone moved it. */
export const loose = signal(false);

/** The part of the map that a card covers, on the left or at the bottom, in pixels. */
export const inset = signal({ left: 0, bottom: 0 });

/** First entry at or after `t`. */
function lower(at: Uint32Array, t: number): number {
  let lo = 0,
    hi = at.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (at[m] < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export class RouteMap implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly undo: (() => void)[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private last = 0;
  /** Milliseconds per frame lately, to notice a slow device. */
  private pace = 16;
  private called = 0;
  private skip = false;
  private going = false;
  private ink = '#000';
  private paper = '#fff';
  private quiet = '#888';
  private of: OpenRide | null = null;
  private cam: Camera = { x: 0, y: 0, s: 1 };
  /** The stretch of time the camera was last sent to. */
  private sent = { from: NaN, to: NaN };
  private arrived = false;
  /** Nothing is drawn while the map is scrolled out of view. */
  private seen = true;
  /** Beside the lists the map is as tall as the window under the timeline. Until the page is scrolled that far, this much of it lies below the window's lower edge. */
  private under = 0;
  private backdrop: Backdrop | null = null;

  constructor(private readonly host: HTMLElement) {
    host.append(this.canvas);
    const size = new ResizeObserver(() => this.resize()),
      sight = new IntersectionObserver(
        e => {
          this.seen = e[e.length - 1].isIntersecting;
          repaint();
        },
        { rootMargin: '60px' },
      );
    size.observe(host);
    sight.observe(host);
    const theme = () => {
        this.colours();
        repaint();
      },
      dark = matchMedia('(prefers-color-scheme: dark)'),
      forced = new MutationObserver(theme);
    dark.addEventListener('change', theme);
    forced.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      f: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      host.addEventListener(type, f, options);
      this.undo.push(() => host.removeEventListener(type, f, options));
    };
    on('pointerdown', e => this.down(e));
    on('pointermove', e => this.move(e));
    on('pointerup', e => this.up(e, false));
    on('pointercancel', e => this.up(e, true));
    on('pointerleave', e => {
      if (e.pointerType === 'mouse' && !this.fingers.size) {
        this.over = null;
        this.pointer = false;
        point(null);
      }
    });
    on('wheel', e => this.wheel(e), { passive: false });
    on('keydown', e => this.key(e));
    // One finger scrolls the page past the map, two fingers move the map.
    on(
      'touchmove',
      e => {
        if (e.touches.length > 1 && e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
    let scale = 1;
    const pinch = (
      type: string,
      f: (e: Event & { scale: number; clientX: number; clientY: number }) => void,
    ) => {
      const g = (e: Event) => {
        e.preventDefault();
        if (!this.fingers.size) f(e as Event & { scale: number; clientX: number; clientY: number });
      };
      host.addEventListener(type, g, { passive: false });
      this.undo.push(() => host.removeEventListener(type, g));
    };
    pinch('gesturestart', () => {
      scale = 1;
    });
    pinch('gesturechange', e => {
      this.zoomAt(e.scale / scale, this.spot(e));
      scale = e.scale;
    });
    this.undo.push(
      () => size.disconnect(),
      () => sight.disconnect(),
      () => forced.disconnect(),
      () => dark.removeEventListener('change', theme),
      addPainter(this),
      effect(() => {
        void marks.value;
        void selected.value;
        void picked.value;
        void held.value;
        void miles.value;
        void inset.value;
        repaint();
      }),
    );
    const scroll = () => {
      if (this.measure()) invalidate(this);
    };
    addEventListener('scroll', scroll, { passive: true });
    this.undo.push(() => removeEventListener('scroll', scroll));
    void document.fonts?.ready.then(repaint);
  }

  destroy() {
    for (const f of this.undo) f();
    this.setBackdrop(null);
    this.host.replaceChildren();
    loose.value = false;
  }

  /** Puts a street map under the route, or takes it away. */
  setBackdrop(b: Backdrop | null) {
    this.backdrop?.destroy();
    this.backdrop = b;
    repaint();
  }

  private colours() {
    const style = getComputedStyle(this.host);
    this.ink = style.color;
    this.paper = style.caretColor;
    this.quiet = style.textDecorationColor;
  }

  private resize() {
    this.w = this.host.clientWidth;
    this.h = this.host.clientHeight;
    this.dpr = Math.min(3, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.colours();
    this.measure();
    this.backdrop?.resize();
    if (!loose.peek()) this.arrived = false;
    this.paint(performance.now());
  }

  /**
   * Finds out how much of the map is below the window, and says whether that has changed.
   * If only a strip of it shows, the way is not squeezed into that: it would grow too much while the page is scrolled.
   */
  private measure(): boolean {
    const card = this.host.closest<HTMLElement>('.route')!,
      under =
        getComputedStyle(card).position === 'sticky'
          ? clamp(
              Math.round(card.getBoundingClientRect().bottom - innerHeight),
              0,
              Math.round(this.h * 0.42),
            )
          : 0;
    if (under === this.under) return false;
    this.under = under;
    card.style.setProperty('--fold', `${under}px`);
    return true;
  }
  /** The lower part of the map that cannot be seen. */
  private get hidden() {
    return inset.peek().bottom + this.under;
  }

  // --- the camera ------------------------------------------------------------------------------

  private X(x: number) {
    return (x - this.cam.x) * this.cam.s + this.w / 2;
  }
  private Y(y: number) {
    return (y - this.cam.y) * this.cam.s + this.h / 2;
  }
  /** Where on the ground a point of the screen lies. */
  private ground(p: Point): Point {
    return {
      x: this.cam.x + (p.x - this.w / 2) / this.cam.s,
      y: this.cam.y + (p.y - this.h / 2) / this.cam.s,
    };
  }
  private spot(e: { clientX: number; clientY: number }): Point {
    const b = this.canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }
  private get least() {
    const { w, h } = this.of!.route;
    return 0.6 * Math.min(MAX_SCALE, this.w / (2 * w), this.h / (2 * h));
  }

  /** The camera that shows everything ridden between two moments. */
  private fit(from: number, to: number): Camera {
    const { x, y, levels } = this.of!.route;
    let at = levels[0].at,
      i = 0,
      j = 0;
    for (const l of levels) {
      at = l.at;
      i = lower(at, from);
      j = lower(at, to);
      if (j - i <= 1500) break;
    }
    const all = levels[0].at,
      first = Math.min(all.length - 1, Math.max(0, lower(all, from))),
      last = Math.max(0, lower(all, to) - 1);
    let west = Infinity,
      east = -Infinity,
      north = Infinity,
      south = -Infinity;
    const add = (t: number) => {
      west = Math.min(west, x[t]);
      east = Math.max(east, x[t]);
      north = Math.min(north, y[t]);
      south = Math.max(south, y[t]);
    };
    for (; i < j; i++) add(at[i]);
    add(all[first]);
    add(all[last]);
    // Room for the marks all around, for the buttons on the right, and for a card if one lies over the map.
    const { left } = inset.peek(),
      bottom = this.hidden,
      k = Math.min(1, (this.w - left) / 340),
      l = left + 36 * k,
      r = 62 * k,
      w = this.w - l - r,
      h = this.h - bottom,
      rim = Math.min(48, h * 0.16);
    const s = Math.min(
      MAX_SCALE,
      w / Math.max(LEAST_VIEW, east - west),
      (h - 2 * rim) / Math.max(LEAST_VIEW, south - north),
    );
    return { x: (west + east) / 2 - (l - r) / 2 / s, y: (north + south) / 2 + bottom / 2 / s, s };
  }

  private drift: { x: number; y: number } | null = null;
  private aim: { s: number; ground: Point; at: Point } | null = null;

  /** Moves the camera on by `dt` milliseconds. Says whether it is still on its way. */
  private step(dt: number): boolean {
    const { cam } = this;
    if (view.from !== this.sent.from || view.to !== this.sent.to) {
      this.sent = { ...view };
      this.drift = this.aim = null;
      if (loose.peek()) loose.value = false;
    }
    if (!loose.peek()) {
      const goal = this.fit(view.from, view.to);
      if (!this.arrived || prefersReducedMotion()) {
        this.cam = goal;
        this.arrived = true;
        return false;
      }
      const k = 1 - Math.exp(-dt / 105),
        w0 = 1 / cam.s,
        w1 = 1 / goal.s,
        w = w0 * (w1 / w0) ** k;
      // The centre moves in step with the zoom, so that the way there stays in sight.
      const p = Math.abs(w1 - w0) < 0.002 * w0 ? k : (w - w0) / (w1 - w0);
      cam.x = mix(cam.x, goal.x, p);
      cam.y = mix(cam.y, goal.y, p);
      cam.s = 1 / w;
      if (
        Math.hypot(goal.x - cam.x, goal.y - cam.y) * goal.s < 0.3 &&
        Math.abs(w1 / w - 1) < 0.001
      ) {
        this.cam = goal;
        return false;
      }
      return true;
    }
    if (this.aim) {
      const { s, ground, at } = this.aim,
        k = prefersReducedMotion() ? 1 : 1 - Math.exp(-dt / 60);
      cam.s *= (s / cam.s) ** k;
      if (Math.abs(s / cam.s - 1) < 0.001) {
        cam.s = s;
        this.aim = null;
      }
      cam.x = ground.x - (at.x - this.w / 2) / cam.s;
      cam.y = ground.y - (at.y - this.h / 2) / cam.s;
      return this.aim !== null;
    }
    if (this.drift) {
      cam.x -= (this.drift.x * dt) / cam.s;
      cam.y -= (this.drift.y * dt) / cam.s;
      const slow = 0.996 ** dt;
      this.drift = { x: this.drift.x * slow, y: this.drift.y * slow };
      if (Math.hypot(this.drift.x, this.drift.y) < 0.015) this.drift = null;
      return this.drift !== null;
    }
    return false;
  }

  /** Takes the camera out of the timeline's hands. */
  private detach() {
    holdView();
    this.sent = { ...view };
    this.drift = this.aim = null;
    loose.value = true;
  }

  private zoomAt(factor: number, at: Point) {
    if (!this.of) return;
    const s = clamp((this.aim?.s ?? this.cam.s) * factor, this.least, MAX_SCALE),
      ground = this.ground(at);
    this.detach();
    this.aim = { s, ground, at };
    invalidate(this);
  }
  zoom(factor: number) {
    this.zoomAt(factor, { x: (this.w + inset.peek().left) / 2, y: (this.h - this.hidden) / 2 });
  }
  /** Back to what the timeline shows. */
  rejoin() {
    loose.value = false;
    this.drift = this.aim = null;
    invalidate(this);
  }

  // --- drawing ---------------------------------------------------------------------------------

  paint(now: number) {
    const r = ride.peek();
    if (!r || !this.w || !this.h || !r.route.levels.length) return;
    if (r !== this.of) {
      this.of = r;
      this.arrived = false;
      this.sent = { from: NaN, to: NaN };
    }
    if (!this.seen) {
      this.arrived = this.arrived && loose.peek();
      return;
    }
    const gap = now - this.called;
    this.called = now;
    this.pace = this.going || gap < 120 ? mix(this.pace, Math.min(gap, 200), 0.15) : 16;
    // On a slow device the timeline goes first. While the map only follows it, every other frame has to do.
    this.skip = !this.skip && this.pace > 26 && !loose.peek() && !held.peek();
    if (this.skip) {
      invalidate(this);
      return;
    }
    this.going = this.step(this.going ? clamp(now - this.last, 1, 80) : 16);
    this.last = now;
    this.moveBackdrop();
    this.draw(r);
    if (this.going) invalidate(this);
  }

  private moveBackdrop() {
    if (!this.backdrop) return;
    const { lat, lon } = this.of!.route,
      rad = Math.PI / 180,
      metres = EARTH * Math.cos(lat * rad),
      { x, y, s } = this.cam;
    this.backdrop.move(
      lon + x / metres / rad,
      Math.atan(Math.sinh(Math.asinh(Math.tan(lat * rad)) - y / metres)) / rad,
      Math.log2((s * 2 * Math.PI * metres) / 512),
    );
  }

  /** The level of detail that is just fine enough for the scale. */
  private level(): RouteLevel {
    const { levels } = this.of!.route;
    let best = levels[0];
    for (const l of levels) if (l.gap * this.cam.s <= 2) best = l;
    return best;
  }

  /** The last fix before a moment, and the first one from it on. */
  private before(t: number) {
    const { at } = this.of!.route.levels[0];
    return at[Math.max(0, lower(at, t) - 1)];
  }
  private after(t: number) {
    const { at } = this.of!.route.levels[0];
    return at[Math.min(at.length - 1, lower(at, t))];
  }
  private place(t: number): Point {
    const { x, y } = this.of!.route;
    return { x: this.X(x[t]), y: this.Y(y[t]) };
  }

  /** Adds the way between two moments to a path and leaves out what is out of sight. */
  private trace(path: Path2D, from: number, to: number) {
    const { x, y, levels } = this.of!.route,
      all = levels[0].at,
      i0 = lower(all, from),
      i1 = lower(all, to) - 1;
    if (i1 < i0) return;
    const { at, box } = this.level(),
      { cam } = this,
      rx = (this.w / 2 + 12) / cam.s,
      ry = (this.h / 2 + 12) / cam.s;
    let down = false;
    const go = (t: number) => {
      if (down) path.lineTo(this.X(x[t]), this.Y(y[t]));
      else path.moveTo(this.X(x[t]), this.Y(y[t]));
      down = true;
    };
    go(all[i0]);
    const end = lower(at, all[i1]);
    for (let i = lower(at, all[i0] + 1); i < end;) {
      const b = (i / BOX) * 4;
      if (
        i % BOX === 0 &&
        i + BOX <= end &&
        (box[b] > cam.x + rx ||
          box[b + 2] < cam.x - rx ||
          box[b + 1] > cam.y + ry ||
          box[b + 3] < cam.y - ry)
      ) {
        if (down) go(at[i]);
        down = false;
        i += BOX;
        go(at[i - 1]);
      } else go(at[i++]);
    }
    go(all[i1]);
  }

  private stroke(path: Path2D, colour: string, width: number, dash: number[] = [], alpha = 1) {
    const { ctx } = this;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke(path);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  private draw(r: OpenRide) {
    const { ctx } = this,
      street = this.backdrop !== null;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.lineJoin = ctx.lineCap = 'round';

    // What the timeline shows is drawn in ink, the rest of the way in grey.
    const way = new Path2D(),
      here = new Path2D(),
      whole = !zoomed.peek();
    for (const [a, b] of ridden()) {
      if (whole || b <= view.from || a >= view.to) {
        this.trace(way, a, b);
        continue;
      }
      if (a < view.from) this.trace(way, a, view.from + 1);
      if (b > view.to) this.trace(way, view.to - 1, b);
      this.trace(here, Math.max(a, view.from), Math.min(b, view.to));
    }
    ctx.lineJoin = 'bevel'; // the points lie closer than one could tell the difference
    if (street) {
      const rim = new Path2D(way);
      rim.addPath(here);
      this.stroke(rim, this.paper, 7, [], 0.85);
    }
    this.stroke(way, whole ? this.ink : this.quiet, 3);
    this.stroke(here, this.ink, 3.5);

    // While an end is held, the way that was recorded during the pause shows where it can go.
    const h = held.peek();
    if (h) {
      const ghost = new Path2D();
      this.trace(ghost, h.from, h.to);
      this.stroke(ghost, this.ink, 2.5, [0.1, 6], 0.7);
    }

    // A pause leaves a gap in the track. Everyone who reads the file bridges it with a straight line, and so does this map.
    const gaps = new Path2D();
    for (const c of covers) {
      if (c.alpha <= 0.5 || c.open) continue;
      const a = this.place(this.before(Math.ceil(c.a))),
        b = this.place(this.after(Math.floor(c.b)));
      if (Math.hypot(a.x - b.x, a.y - b.y) < 5) continue;
      gaps.moveTo(a.x, a.y);
      gaps.lineTo(b.x, b.y);
    }
    if (street) this.stroke(gaps, this.paper, 7, [], 0.85);
    this.stroke(gaps, this.ink, 2.5, [8, 7]);

    const back = new Path2D();
    for (const [a, b] of recovered()) this.trace(back, a - 1, b + 1);
    this.stroke(back, '#000', 8);
    this.stroke(back, YELLOW, 5);

    const { at } = r.route.levels[0],
      first = this.place(at[0]),
      last = this.place(at[at.length - 1]);
    this.dot(last, 6, this.ink, this.paper);
    this.dot(first, 6, this.paper, this.ink);
    this.drawMarks(r);
    this.drawGrips();
    this.drawHover(r);
    this.drawScale();
  }

  private dot(p: Point, radius: number, fill: string, rim: string, width = 2.5) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, 7);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  private plate(text: string, p: Point, below = true) {
    const { ctx } = this;
    ctx.font = `600 14px ${FONT}`;
    const half = ctx.measureText(text).width / 2 + 9,
      x = clamp(p.x, half + 4, this.w - half - 4),
      end = this.h - this.hidden,
      y = clamp(below && p.y + 46 < end ? p.y + 30 : p.y - 30, 17, end - 17);
    ctx.fillStyle = '#101112';
    ctx.beginPath();
    ctx.roundRect(x - half, y - 13, half * 2, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
  }

  /** Marks as they were drawn last, for finding them under the pointer. */
  private shown: (Point & { mark: Mark; radius: number })[] = [];
  private over: Mark | null = null;

  /** Pauses keep their size at any scale. Where they crowd, the more important one stays. */
  private drawMarks(r: OpenRide) {
    const { ctx } = this,
      chosen = selected.peek(),
      stop = picked.peek()?.stop ?? null;
    const isChosen = (m: Mark) => (m.stop ? !chosen && m.stop === stop : m.id === chosen),
      rank = (m: Mark) => (isChosen(m) ? 0 : m.rank);
    this.shown = [];
    for (const m of [...marks.peek()].sort(
      (a, b) => rank(a) - rank(b) || b.b - b.a - (a.b - a.a),
    )) {
      const p = this.place(this.before(Math.ceil(m.a))),
        k = rank(m);
      if (p.x < -16 || p.y < -16 || p.x > this.w + 16 || p.y > this.h + 16) continue;
      const room = k === 0 ? 0 : m.rank > 3 ? 44 : 24;
      if (this.shown.some(q => Math.hypot(q.x - p.x, q.y - p.y) < room)) continue;
      this.shown.push({ ...p, mark: m, radius: k === 0 ? 14 : m.rank > 3 ? 9 : 12 });
    }
    for (const q of [...this.shown].reverse()) {
      const { mark, radius } = q,
        big = mark === this.over ? radius + 2 : radius;
      this.dot(q, big, mark.kind === 'found' ? YELLOW : '#fff', '#000', 2);
      ctx.fillStyle = '#000';
      if (mark.kind === 'stop')
        ctx.fillRect(q.x - big * 0.33, q.y - big * 0.33, big * 0.66, big * 0.66);
      else
        for (const side of [-1, 1])
          ctx.fillRect(
            q.x + side * big * 0.24 - big * 0.12,
            q.y - big * 0.42,
            big * 0.24,
            big * 0.84,
          );
    }
    const named =
      this.shown.find(q => q.mark === this.over) ?? this.shown.find(q => isChosen(q.mark));
    if (named)
      this.plate(
        `${named.mark.kind === 'stop' ? 'Stopped' : 'Paused'} ${short(named.mark.b - named.mark.a)}${named.mark === this.over ? `, ${when(r, r.t0 + named.mark.a, false)}` : ''}`,
        named,
      );
  }

  private grips: (Point & { edge: Edge })[] = [];
  /** If the two ends of the chosen pause lie apart, each can be taken and moved along the way. */
  private drawGrips() {
    const c = covers.find(q => q.id === selected.peek());
    this.grips = [];
    if (!c || c.open) return;
    const a = this.place(this.before(Math.ceil(c.a))),
      b = this.place(this.after(Math.floor(c.b)));
    if (Math.hypot(a.x - b.x, a.y - b.y) < 30 && !held.peek()) return;
    this.grips = [
      { ...a, edge: 'start' },
      { ...b, edge: 'end' },
    ];
    const h = held.peek();
    for (const g of this.grips) {
      this.dot(g, h?.edge === g.edge ? 12 : 10, '#fff', '#000', 2.5);
      this.dot(g, 2.5, '#000', '#000', 1);
    }
    const g = h && this.grips.find(q => q.edge === h.edge),
      r = this.of!;
    if (g) this.plate(clock(r, r.t0 + (g.edge === 'start' ? c.a : c.b)), g, false);
  }

  private drawHover(r: OpenRide) {
    if (hover.t === null || this.over || dragging.peek()) return;
    const t = clamp(Math.floor(hover.t), 0, r.length - 1),
      p = this.place(this.after(t));
    this.dot(p, 6.5, this.ink, this.paper);
    if (this.pointer)
      this.plate(`${when(r, r.t0 + t)}   ${speed(r.speed.levels[0][t])} ${speedUnit()}`, p, false);
  }

  private drawScale() {
    const { ctx } = this,
      { lat } = this.of!.route,
      rad = Math.PI / 180;
    // The plane is true to scale at the centre of the route. Elsewhere the latitude decides.
    const here = Math.atan(
        Math.sinh(Math.asinh(Math.tan(lat * rad)) - this.cam.y / (EARTH * Math.cos(lat * rad))),
      ),
      metre = (this.cam.s * Math.cos(lat * rad)) / Math.cos(here);
    const unit = miles.peek() ? (104 / metre > 1609 ? 1609.344 : 0.3048) : 1,
      most = 104 / metre / unit,
      ten = 10 ** Math.floor(Math.log10(most)),
      n = [5, 2, 1].find(k => k * ten <= most)! * ten;
    const long = n * unit * metre,
      x = 12.5,
      y = this.h - this.hidden - (this.backdrop && this.w < 520 ? 35.5 : 13.5), // above the credit where both do not fit side by side
      text = miles.peek()
        ? `${n} ${unit > 1 ? 'mi' : 'ft'}`
        : n >= 1000
          ? `${n / 1000} km`
          : `${n} m`;
    ctx.beginPath();
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x, y);
    ctx.lineTo(x + long, y);
    ctx.lineTo(x + long, y - 6);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = this.paper;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = this.ink;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `500 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.paper;
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, x + 5, y - 6);
    ctx.fillStyle = this.ink;
    ctx.fillText(text, x + 5, y - 6);
  }

  // --- finding things under the pointer --------------------------------------------------------

  private markAt(p: Point, reach: number) {
    return (
      this.shown
        .filter(q => Math.hypot(q.x - p.x, q.y - p.y) < q.radius + reach)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]
        ?.mark ?? null
    );
  }
  private gripAt(p: Point, reach: number) {
    return (
      this.grips
        .filter(g => Math.hypot(g.x - p.x, g.y - p.y) < reach)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0] ??
      null
    );
  }

  /** The moment at which the rider passed closest to a point of the screen. */
  private momentAt(p: Point, reach: number): number | null {
    const { x, y } = this.of!.route,
      { at, box } = this.level(),
      g = this.ground(p),
      far = reach / this.cam.s;
    let least = far * far,
      best: number | null = null;
    for (const [from, to] of ridden()) {
      const end = lower(at, to);
      for (let i = lower(at, from); i < end;) {
        const b = (i / BOX) * 4;
        if (
          i % BOX === 0 &&
          (box[b] > g.x + far ||
            box[b + 2] < g.x - far ||
            box[b + 1] > g.y + far ||
            box[b + 3] < g.y - far)
        ) {
          i += BOX;
          continue;
        }
        const t = at[i],
          u = i + 1 < end ? at[i + 1] : t,
          dx = x[u] - x[t],
          dy = y[u] - y[t],
          long = dx * dx + dy * dy;
        const k = long ? clamp(((g.x - x[t]) * dx + (g.y - y[t]) * dy) / long, 0, 1) : 0,
          d = (x[t] + k * dx - g.x) ** 2 + (y[t] + k * dy - g.y) ** 2;
        if (d < least) {
          least = d;
          best = t + k * (u - t);
        }
        i++;
      }
    }
    return best;
  }

  /** The moment closest to a point, looking along the way from `t`. So a pause does not jump to another lap. */
  private momentAlong(p: Point, t: number): number {
    const { x, y, levels } = this.of!.route,
      { at } = levels[Math.max(1, levels.indexOf(this.level()))] ?? levels[0],
      g = this.ground(p),
      start = Math.min(at.length - 1, lower(at, t));
    let best = at[start],
      least = Math.hypot(x[best] - g.x, y[best] - g.y);
    const far = least * 3 + 90 / this.cam.s;
    for (const dir of [-1, 1]) {
      let way = 0;
      for (let i = start + dir; i >= 0 && i < at.length && way < far; i += dir) {
        way += Math.hypot(x[at[i]] - x[at[i - dir]], y[at[i]] - y[at[i - dir]]);
        const d = Math.hypot(x[at[i]] - g.x, y[at[i]] - g.y);
        if (d < least) {
          least = d;
          best = at[i];
        }
      }
    }
    return best;
  }

  // --- pointer, wheel and keys -----------------------------------------------------------------

  private fingers = new Map<number, Point>();
  private pointer = false;
  private grab = { ground: { x: 0, y: 0 }, s: 1, wide: 0 };
  private press = { x: 0, y: 0, at: 0, moved: false };
  private trail: (Point & { at: number })[] = [];
  private lastTap = { x: 0, y: 0, at: -1e9 };
  private drag: { on: EdgeDrag; t: number; off: Point } | null = null;

  /** Middle of the fingers and their distance. */
  private hand(): Point & { wide: number } {
    const [a, b = a] = [...this.fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, wide: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  private regrab() {
    const m = this.hand();
    this.grab = { ground: this.ground(m), s: this.cam.s, wide: m.wide };
    this.trail = [];
  }

  private down(e: PointerEvent) {
    if (e.button || !this.of || (e.target as Element).closest('button, a')) return;
    const p = this.spot(e),
      touch = e.pointerType !== 'mouse';
    interrupt();
    this.host.setPointerCapture(e.pointerId);
    this.fingers.set(e.pointerId, p);
    if (this.fingers.size > 1) {
      this.letGo(false);
      this.detach();
      this.regrab();
      this.press.moved = true;
      return;
    }
    const grip = this.gripAt(p, touch ? 26 : 15);
    if (grip) {
      e.preventDefault();
      // Escape ends a pull while the button is still down. Until it comes up, the mouse only looks.
      const on = new EdgeDrag(selected.value!, grip.edge, () => {
        if (this.drag) this.fingers.clear();
        this.drag = null;
      });
      this.drag = { on, t: on.startSecond, off: { x: grip.x - p.x, y: grip.y - p.y } };
      return;
    }
    if (loose.peek()) this.drift = this.aim = null;
    this.press = { ...p, at: e.timeStamp, moved: false };
    this.regrab();
  }

  private move(e: PointerEvent) {
    if (!this.of) return;
    const p = this.spot(e);
    if (!this.fingers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') this.look(p);
      return;
    }
    this.fingers.set(e.pointerId, p);
    if (this.drag) {
      this.slide(p);
      return;
    }
    const two = this.fingers.size > 1;
    // On a phone one finger belongs to the page, unless the map fills it.
    if (!two && e.pointerType === 'touch' && !wide.peek()) return;
    if (!two && !this.press.moved) {
      if (Math.hypot(p.x - this.press.x, p.y - this.press.y) < 4) return;
      this.press.moved = true;
      this.detach();
      // The spot that was grabbed sticks to the pointer, not the one it has reached by now.
      this.grab = { ground: this.ground(this.press), s: this.cam.s, wide: 0 };
      this.trail = [];
      hover.t = this.over = null;
    }
    const m = this.hand(),
      { ground } = this.grab;
    if (two && this.grab.wide > 10)
      this.cam.s = clamp((this.grab.s * m.wide) / this.grab.wide, this.least, MAX_SCALE);
    this.cam.x = ground.x - (m.x - this.w / 2) / this.cam.s;
    this.cam.y = ground.y - (m.y - this.h / 2) / this.cam.s;
    this.canvas.style.cursor = 'grabbing';
    this.trail.push({ ...p, at: e.timeStamp });
    while (this.trail.length > 2 && e.timeStamp - this.trail[0].at > 90) this.trail.shift();
    invalidate(this);
  }

  private up(e: PointerEvent, cancelled: boolean) {
    if (!this.fingers.delete(e.pointerId)) return;
    if (this.drag) {
      this.letGo(!cancelled);
      return;
    }
    if (this.fingers.size) {
      this.regrab();
      return;
    }
    this.canvas.style.cursor = '';
    if (cancelled) return;
    const p = this.spot(e);
    if (this.press.moved) {
      const a = this.trail[0],
        dt = a ? e.timeStamp - a.at : 0;
      if (
        this.trail.length > 1 &&
        dt > 8 &&
        e.timeStamp - this.trail[this.trail.length - 1].at < 60 &&
        !prefersReducedMotion()
      )
        this.drift = { x: (p.x - a.x) / dt, y: (p.y - a.y) / dt };
      invalidate(this);
    } else if (e.timeStamp - this.press.at < 500) this.tap(p, e);
  }

  private tap(p: Point, e: PointerEvent) {
    const touch = e.pointerType !== 'mouse',
      mark = this.markAt(p, touch ? 12 : 4);
    if (
      e.timeStamp - this.lastTap.at < 320 &&
      Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 30
    ) {
      this.lastTap.at = -1e9;
      this.zoomAt(2.5, p);
      return;
    }
    this.lastTap = { ...p, at: e.timeStamp };
    if (mark) {
      pickAt(mark.id, mark.stop);
      focus(mark.a, mark.b);
      return;
    }
    // A small map on a phone is hard to aim at, so any other touch opens it wide.
    if (touch && !wide.peek()) {
      wide.value = true;
      return;
    }
    const t = this.momentAt(p, touch ? 24 : 14);
    if (t === null) {
      pickAt(null);
      return;
    }
    const span = Math.min(view.to - view.from, 1200);
    glide(t - span / 2, t + span / 2);
    hover.t = t;
  }

  /** Follows the mouse: names the pause or the moment under it. */
  private look(p: Point) {
    const grip = this.gripAt(p, 15),
      mark = grip ? null : this.markAt(p, 4);
    this.over = mark;
    point(mark || grip ? null : this.momentAt(p, 14));
    this.canvas.style.cursor = grip ? 'grab' : mark || hover.t !== null ? 'pointer' : 'grab';
    this.pointer = hover.t !== null;
  }

  private letGo(keep: boolean) {
    const { drag } = this;
    this.drag = null;
    drag?.on.finish(keep);
  }

  private slide(p: Point) {
    const d = this.drag!,
      r = this.of!,
      q = { x: p.x + d.off.x, y: p.y + d.off.y };
    d.t = this.momentAlong(q, d.t);
    // Near a place where the rider stopped or rode off, that moment counts. A stop is one place but takes time:
    // its last moment is where a pause ends, its first where one begins.
    const near = d.on.snapTimes
      .map(m => m - r.t0)
      .filter(m => {
        const s = this.place(this.after(Math.round(m)));
        return Math.hypot(s.x - q.x, s.y - q.y) < 12 && Math.abs(m - d.t) < 7200;
      });
    const t = near.length ? (d.on.edge === 'end' ? Math.max(...near) : Math.min(...near)) : d.t;
    d.on.move(t, 0);
  }

  private wheel(e: WheelEvent) {
    if (!this.of) return;
    const factor = wheelFactor(e);
    if (factor === null) return;
    e.preventDefault();
    interrupt();
    this.zoomAt(1 / factor, this.spot(e));
  }

  private key(e: KeyboardEvent) {
    if (e.target !== this.host || e.altKey || e.ctrlKey || e.metaKey || !this.of) return;
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (by) {
      this.detach();
      this.cam.x += (by[0] * 70) / this.cam.s;
      this.cam.y += (by[1] * 70) / this.cam.s;
      invalidate(this);
    } else if (e.key === '+' || e.key === '=') this.zoom(1.8);
    else if (e.key === '-') this.zoom(1 / 1.8);
    else if (e.key === '0' || e.key === 'Home') this.rejoin();
    else return;
    e.preventDefault();
  }
}
