/** The speed chart on its strip of road, and everything a pointer can do to it. */

import { effect } from '@preact/signals';
import { indexAt } from '../core/samples';
import type { ChartData, OpenRide } from '../engine/engine';
import { clock, dayMark, miles, reach, short, speed, speedScale, speedUnit, when } from './format';
import { animate, clamp, type Painter } from './motion';
import { type Edge, EdgeDrag } from './edge';
import { interrupt } from './opening';
import { addPainter, coast, covers, type Cover, edition, focus, holdView, hover, limits, MIN_SPAN, point, recovered, repaint, setView, showAll, view, wheelZoom, zoom, zoomed } from './stage';
import { wheelFactor } from './wheel';
import { dragging, nudge, pauses, pickAt, remove, ride, selected, stops } from './store';

export const ROAD = '#2e3033', YELLOW = '#f7b80a';
const RIDDEN = '#5b5f63', CURVE = '#e4e5e5', CURVE_BACK = '#ffe08a', QUIET = '#b9bbbd', FONT = '"Sofia Sans", system-ui, sans-serif';
const HEAD = 38, AXIS = 28, NARROW = 7;

/** Speed curve over a stretch of time. Coarser levels fade into finer ones, so zooming never jumps. */
export function curveOf(c: ChartData, from: number, to: number, X: (t: number) => number, Y: (v: number) => number): { curve: Path2D; area: Path2D } {
  const perPixel = 1 / Math.max(1e-9, X(1) - X(0)), want = Math.log2(Math.max(1, perPixel * 1.7));
  const last = c.levels.length - 1, k = Math.min(Math.floor(want), last), f = k < last ? want - k : 0;
  const a = c.levels[k], b = c.levels[Math.min(k + 1, last)], step = 2 ** k;
  const i0 = Math.max(0, Math.floor(from / step) - 1), i1 = Math.min(a.length - 1, Math.ceil(to / step) + 1);
  const curve = new Path2D();
  for (let i = i0; i <= i1; i++) {
    let v = a[i];
    if (f > 0) {
      const j = i >> 1, side = i & 1 ? Math.min(b.length - 1, j + 1) : Math.max(0, j - 1);
      v += (0.75 * b[j] + 0.25 * b[side] - v) * f;
    }
    const x = X((i + 0.5) * step), y = Y(v);
    if (i === i0) curve.moveTo(x, y); else curve.lineTo(x, y);
  }
  const area = new Path2D(curve), floor = Y(0);
  area.lineTo(X((i1 + 0.5) * step), floor);
  area.lineTo(X((i0 + 0.5) * step), floor);
  area.closePath();
  return { curve, area };
}

/** White diagonal bars, as painted on road that must not be driven on. */
function hatch(ctx: CanvasRenderingContext2D, dpr: number): CanvasPattern {
  const size = Math.round(13 * dpr), tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const t = tile.getContext('2d')!;
  t.strokeStyle = '#fff';
  t.lineWidth = 2.6 * dpr;
  t.beginPath();
  for (const k of [-1, 0, 1]) { t.moveTo((k - 0.25) * size, 1.25 * size); t.lineTo((k + 1.25) * size, -0.25 * size); }
  t.stroke();
  return ctx.createPattern(tile, 'repeat')!;
}

const TICKS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];

export class Timeline implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly front = this.canvas.getContext('2d', { alpha: false })!;
  /** The finished chart. It is drawn anew when something changes, but not when only the pointer moves. */
  private readonly still = document.createElement('canvas');
  private readonly ctx = this.still.getContext('2d', { alpha: false })!;
  private drawn = -1;
  private readonly edges: Record<Edge, { box: HTMLElement; time: HTMLElement; shown: string }>;
  private readonly undo: (() => void)[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private bars: CanvasPattern | null = null;
  /** Keeps the bars of a pause in place while its edges move. */
  private anchors = new Map<string, number>();
  private of: OpenRide | null = null;

  constructor(private readonly host: HTMLElement) {
    host.append(this.canvas);
    const edge = (which: Edge) => {
      const box = document.createElement('div'), grip = document.createElement('i'), time = document.createElement('b');
      box.className = `edge ${which}`;
      box.dataset.edge = which;
      box.tabIndex = 0;
      box.setAttribute('role', 'slider');
      box.setAttribute('aria-label', which === 'start' ? 'Pause begins' : 'Pause ends');
      box.hidden = true;
      box.append(grip, time);
      box.addEventListener('keydown', e => this.edgeKey(e, which));
      host.append(box);
      return { box, time, shown: '' };
    };
    this.edges = { start: edge('start'), end: edge('end') };

    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, f: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      el.addEventListener(type, f, options);
      this.undo.push(() => el.removeEventListener(type, f, options));
    };
    on(host, 'pointerdown', e => this.down(e));
    on(host, 'pointermove', e => this.move(e));
    on(host, 'pointerup', e => this.up(e, false));
    on(host, 'pointercancel', e => this.up(e, true));
    on(host, 'pointerleave', e => { if (e.pointerType === 'mouse' && !this.fingers.size) point(null); });
    // The whole band answers to the wheel, with its tools and the small overview.
    on(host.parentElement ?? host, 'wheel', e => this.wheel(e), { passive: false });
    on(host, 'keydown', e => this.key(e));
    // Safari reports trackpad pinches with events of its own.
    let start = { span: 1, t: 0, f: 0.5 };
    const pinch = (type: string, f: (e: Event & { scale: number; clientX: number }) => void) => {
      const g = (e: Event) => { e.preventDefault(); if (!this.fingers.size) f(e as Event & { scale: number; clientX: number }); };
      host.addEventListener(type, g, { passive: false });
      this.undo.push(() => host.removeEventListener(type, g));
    };
    pinch('gesturestart', e => { interrupt(); holdView(); const x = e.clientX - this.left(); start = { span: view.to - view.from, t: this.timeAt(x), f: x / this.w }; });
    pinch('gesturechange', e => { const span = start.span / e.scale; setView(start.t - start.f * span, start.t + (1 - start.f) * span); });

    const size = new ResizeObserver(() => { this.resize(); this.paint(); });
    size.observe(host);
    this.undo.push(() => size.disconnect(), addPainter(this), effect(() => { void selected.value; void miles.value; repaint(); }));
    void document.fonts?.ready.then(() => { this.flag = 0; repaint(); });
  }

  destroy() { for (const f of this.undo) f(); this.host.replaceChildren(); }

  private resize() {
    this.w = this.host.clientWidth;
    this.h = this.host.clientHeight;
    this.dpr = Math.min(3, devicePixelRatio || 1);
    this.canvas.width = this.still.width = Math.round(this.w * this.dpr);
    this.canvas.height = this.still.height = Math.round(this.h * this.dpr);
    this.bars = hatch(this.ctx, this.dpr);
    this.drawn = -1;
  }

  private left() { return this.canvas.getBoundingClientRect().left; }
  private timeAt(x: number) { return view.from + (x / this.w) * (view.to - view.from); }
  private xOf(t: number) { return ((t - view.from) / (view.to - view.from)) * this.w; }

  // --- drawing ---------------------------------------------------------------------------------

  paint() {
    const r = ride.peek(), { front, h } = this;
    if (!r || !this.w || !h) return;
    const X = (t: number) => this.xOf(t), floor = h - AXIS, scale = (floor - HEAD) / r.chart.top, Y = (v: number) => floor - Math.min(r.chart.top, v) * scale;
    if (this.drawn !== edition) { this.drawn = edition; this.paintChart(r, X, Y, floor, scale); this.placeEdges(r, X); }
    front.setTransform(1, 0, 0, 1, 0, 0);
    front.drawImage(this.still, 0, 0);
    front.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paintHover(r, X, Y, floor);
  }

  private paintChart(r: OpenRide, X: (t: number) => number, Y: (v: number) => number, floor: number, scale: number) {
    const { ctx, w, h } = this, { curve, area } = curveOf(r.chart, view.from, view.to, X, Y);
    if (r !== this.of) { this.of = r; this.anchors.clear(); }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ROAD;
    ctx.fillRect(0, 0, w, h);
    ctx.lineJoin = 'bevel';

    // Speed lines, every 10 units or as many as leave room for their labels.
    const lines: [y: number, label: string][] = [], per = 1 / speedScale(), every = [10, 20, 50].find(v => v * per * scale >= 21) ?? 100;
    for (let v = every; v * per < r.chart.top * 0.98; v += every) lines.push([Math.round(Y(v * per)) + 0.5, String(v)]);
    ctx.fillStyle = 'rgba(255,255,255,.09)';
    for (const [y] of lines) ctx.fillRect(0, y - 0.5, w, 1);

    ctx.fillStyle = RIDDEN;
    ctx.fill(area);
    ctx.strokeStyle = CURVE;
    ctx.lineWidth = 1.5;
    ctx.stroke(curve);

    // Riding that came back is painted over in yellow.
    const back = new Path2D(), hills = new Path2D(), line = new Path2D();
    let any = false;
    for (const [from, to] of recovered()) {
      const a = X(from), b = X(to);
      if (b < 0 || a > w) continue;
      const part = curveOf(r.chart, Math.max(from, view.from), Math.min(to, view.to), X, Y);
      back.rect(a, 0, Math.max(1, b - a), floor);
      hills.addPath(part.area);
      line.addPath(part.curve);
      any = true;
    }
    if (any) {
      ctx.save();
      ctx.clip(back);
      ctx.fillStyle = YELLOW;
      ctx.fill(hills);
      ctx.strokeStyle = CURVE_BACK;
      ctx.stroke(line);
      ctx.restore();
    }
    this.paintCovers(X, floor);
    this.paintLabels(r, X, floor);

    ctx.font = `500 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach(([y, text], i) => this.text(i === lines.length - 1 ? `${text} ${speedUnit()}` : text, 12, y - 10, '#d3d5d6'));
    this.paintClock(r, X, floor);
  }

  /** Text with a rim in the colour of the road, readable on anything. */
  private text(s: string, x: number, y: number, colour: string, rim = ROAD, width = 3.5) {
    const { ctx } = this;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rim;
    ctx.lineWidth = width;
    ctx.strokeText(s, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(s, x, y);
  }

  /** Pauses lie over the chart like a barred stretch of road. The speed recorded underneath stays faintly visible. */
  private paintCovers(X: (t: number) => number, floor: number) {
    const { ctx, w } = this, top = HEAD - 8, high = floor - top, tile = Math.round(13 * this.dpr) / this.dpr, chosen = selected.peek();
    for (const c of covers) {
      const a = X(c.a), b = X(c.b);
      if (b < 0 || a > w) continue;
      ctx.globalAlpha = c.alpha;
      if (b - a < NARROW) {
        ctx.fillStyle = '#a9acae';
        ctx.fillRect(a, top, Math.max(1.5, b - a), high);
        continue;
      }
      const l = Math.max(-4, a), wide = Math.min(w + 4, b) - l;
      ctx.fillStyle = 'rgba(31,33,35,.8)';
      ctx.fillRect(l, top, wide, high);
      if (!this.anchors.has(c.id)) this.anchors.set(c.id, c.a);
      this.bars!.setTransform(new DOMMatrix([1 / this.dpr, 0, 0, 1 / this.dpr, X(this.anchors.get(c.id)!) % tile, 0]));
      ctx.globalAlpha = c.alpha * 0.3;
      ctx.fillStyle = this.bars!;
      ctx.fillRect(l, top, wide, high);
      ctx.globalAlpha = c.alpha;
      ctx.fillStyle = '#fff';
      const line = c.id === chosen ? 2 : 1;
      ctx.fillRect(a, top, line, high);
      ctx.fillRect(b - line, top, line, high);
    }
    ctx.globalAlpha = 1;
  }

  /** Says in place what each stretch is, wherever there is room. */
  private paintLabels(r: OpenRide, X: (t: number) => number, floor: number) {
    const { ctx, w } = this, y = floor - 20;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `650 15px ${FONT}`;
    const middle = (a: number, b: number) => (Math.max(a, 0) + Math.min(b, w)) / 2, room = (a: number, b: number) => Math.min(b, w) - Math.max(a, 0);
    for (const c of covers) {
      const a = X(c.a), b = X(c.b);
      if (room(a, b) < 52) continue;
      const time = short(c.b - c.a), text = room(a, b) > 104 ? `Paused ${time}` : time;
      ctx.globalAlpha = c.alpha;
      this.text(text, middle(a, b), y, '#fff', '#212325', 5);
    }
    ctx.globalAlpha = 1;
    // Long stops the timer ran through get a line on the ground, and their length where it fits.
    for (const q of stops.peek()) {
      const from = q.start - r.t0, to = q.end - r.t0, a = X(from), b = X(to);
      if (b < 0 || a > w || covers.some(c => c.alpha > 0.5 && c.a < to - 1 && c.b > from + 1)) continue;
      ctx.fillStyle = '#fff';
      ctx.fillRect(a, floor - 5, Math.max(2, b - a), 5);
      const length = short(to - from);
      if (room(a, b) > 56) this.text(room(a, b) > 118 ? `Stopped ${length}` : length, middle(a, b), y - 2, '#fff', ROAD, 5);
    }
    if (floor < HEAD + 60) return;
    const time = r.ride.samples.time, { gain } = r.live.distance, upTo = (t: number) => gain[Math.min(indexAt(time, r.t0 + t) + 1, gain.length - 1)];
    ctx.fillStyle = '#000';
    for (const [from, to] of recovered()) if (room(X(from), X(to)) >= 58) ctx.fillText(reach((upTo(to) - upTo(from)) / 100), middle(X(from), X(to)), y);
  }

  private paintClock(r: OpenRide, X: (t: number) => number, floor: number) {
    const { ctx, w } = this, pps = w / (view.to - view.from);
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    ctx.fillRect(0, floor, w, 1);
    const step = TICKS.find(s => s * pps >= (s < 60 ? 88 : 72)) ?? 86400;
    ctx.textAlign = 'center';
    ctx.font = `500 13px ${FONT}`;
    for (let c = Math.ceil((r.clock0 + view.from) / step) * step; c <= r.clock0 + view.to; c += step) {
      const t = c - r.clock0, x = X(t);
      if (t < 0 || t > r.length || x < 22 || x > w - 22) continue;
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillRect(Math.round(x), floor, 1, 5);
      const midnight = c % 86400 === 0;
      ctx.fillStyle = midnight ? '#fff' : QUIET;
      ctx.fillText(midnight ? dayMark(r, r.t0 + t) : clock(r, r.t0 + t, step < 60), x, floor + 17);
    }
  }

  private paintHover(r: OpenRide, X: (t: number) => number, Y: (v: number) => number, floor: number) {
    if (hover.t === null || dragging.peek()) return;
    const { front: ctx, w } = this, i = Math.floor(clamp(hover.t, 0, r.length - 1)), x = X(i + 0.5);
    if (x < 0 || x > w) return;
    const v = r.chart.levels[0][i], text = `${when(r, r.t0 + i)}   ${speed(v)} ${speedUnit()}`;
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(Math.round(x), HEAD - 8, 1, floor - HEAD + 8);
    ctx.beginPath();
    ctx.arc(x, Y(v), 4.5, 0, 7);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ROAD;
    ctx.stroke();
    ctx.font = `600 14px ${FONT}`;
    const half = ctx.measureText(text).width / 2 + 10, at = clamp(x, half + 6, w - half - 6);
    ctx.fillStyle = '#101112';
    ctx.beginPath();
    ctx.roundRect(at - half, 3, half * 2, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, at, 16.5);
  }

  /** Keeps the two handles on the edges of the selected pause, and their times apart and inside the view. */
  private placeEdges(r: OpenRide, X: (t: number) => number) {
    const c = covers.find(x => x.id === selected.peek()), at = { start: c ? X(c.a) : 0, end: c ? X(c.b) : 0 };
    const shown = (['start', 'end'] as const).filter(which => {
      const x = at[which], show = !!c && at.end - at.start >= 10 && x >= -2 && x <= this.w + 2 && !(which === 'end' && c.open);
      if (this.edges[which].box.hidden === show) this.edges[which].box.hidden = !show;
      return show;
    });
    if (!c || !shown.length) return;
    for (const which of shown) {
      const e = this.edges[which], t = which === 'start' ? c.a : c.b, time = clock(r, r.t0 + t);
      e.box.style.transform = `translate3d(${at[which]}px,0,0)`;
      if (time === e.shown) continue;
      e.shown = e.time.textContent = time;
      e.box.setAttribute('aria-valuetext', time);
      e.box.setAttribute('aria-valuenow', String(Math.round(t)));
      e.box.setAttribute('aria-valuemin', '0');
      e.box.setAttribute('aria-valuemax', String(r.length));
    }
    // Outside the pause if there is room, otherwise pushed along.
    const wide = (this.flag ||= this.edges[shown[0]].time.offsetWidth), rim = this.w - wide - 4;
    let a = clamp(at.start - wide + 1, 4, rim), b = clamp(at.end - 1, 4, rim);
    if (shown.length === 2 && b < a + wide + 4) { b = Math.min(rim, a + wide + 4); a = Math.min(a, b - wide - 4); }
    this.edges.start.time.style.transform = `translate3d(${a - at.start}px,0,0)`;
    this.edges.end.time.style.transform = `translate3d(${b - at.end}px,0,0)`;
  }
  private flag = 0;

  // --- panning and zooming ---------------------------------------------------------------------

  /** Where each finger or the mouse is while pressed. */
  private fingers = new Map<number, number>();
  private grab = { t: 0, x: 0, y: 0, at: 0, moved: false };
  private pinch: { t1: number; t2: number } | null = null;
  private trail: { x: number; at: number }[] = [];
  private lastTap = { x: 0, at: -1e9 };

  private down(e: PointerEvent) {
    if (e.button || !ride.value) return;
    interrupt();
    holdView();
    const x = e.clientX - this.left(), handle = (e.target as Element).closest<HTMLElement>('.edge');
    this.host.setPointerCapture(e.pointerId);
    this.fingers.set(e.pointerId, x);
    // A second finger always means zooming, even if the first one came down on a handle.
    if (this.fingers.size > 1) { this.drag?.drop(false); this.regrab(e); return; }
    const near = handle && selected.value ? { id: selected.value, edge: handle.dataset.edge as Edge } : e.pointerType === 'mouse' ? this.edgeNear(x) : null;
    if (!near) { this.regrab(e); return; }
    e.preventDefault();
    this.lift(near.id, near.edge, x);
    this.edges[near.edge].box.focus({ preventScroll: true });
  }

  private regrab(e: PointerEvent) {
    const xs = [...this.fingers.values()];
    this.pinch = xs.length === 2 ? { t1: this.timeAt(xs[0]), t2: this.timeAt(xs[1]) } : null;
    this.grab = { t: this.timeAt(xs[0]), x: xs[0], y: e.clientY, at: e.timeStamp, moved: xs.length > 1 || this.grab.moved && this.fingers.size > 1 };
    this.trail = [{ x: xs[0], at: e.timeStamp }];
  }

  private move(e: PointerEvent) {
    const x = e.clientX - this.left();
    if (!this.fingers.has(e.pointerId)) {
      if (e.pointerType !== 'mouse') return;
      point(this.timeAt(x));
      this.canvas.style.cursor = this.edgeNear(x) ? 'ew-resize' : zoomed.peek() ? 'grab' : 'crosshair';
      return;
    }
    this.fingers.set(e.pointerId, x);
    if (this.drag) { this.pull.x = x; this.follow(); return; }
    if (this.pinch) {
      const [x1, x2] = [...this.fingers.values()], { t1, t2 } = this.pinch;
      if (Math.abs(x2 - x1) < 12) return;
      const pps = Math.abs((x2 - x1) / (t2 - t1 || 1e-6)), { lo, hi } = limits(), span = clamp(this.w / pps, MIN_SPAN, hi - lo);
      const from = (t1 + t2) / 2 - ((x1 + x2) / 2 / this.w) * span;
      setView(from, from + span);
      return;
    }
    if (!this.grab.moved && Math.hypot(x - this.grab.x, e.clientY - this.grab.y) < 5) return;
    if (!this.grab.moved) { this.grab.moved = true; this.grab.t = this.timeAt(x); hover.t = null; }
    if (e.pointerType === 'mouse') this.canvas.style.cursor = 'grabbing';
    const span = view.to - view.from, from = this.grab.t - (x / this.w) * span;
    setView(from, from + span);
    this.trail.push({ x, at: e.timeStamp });
    while (this.trail.length > 2 && e.timeStamp - this.trail[0].at > 90) this.trail.shift();
  }

  private up(e: PointerEvent, cancelled: boolean) {
    if (!this.fingers.delete(e.pointerId)) return;
    const x = e.clientX - this.left();
    if (this.drag) { this.drag.drop(!cancelled); return; }
    if (this.fingers.size) { this.regrab(e); this.grab.moved = true; return; }
    this.pinch = null;
    if (cancelled) return;
    if (this.grab.moved) {
      const first = this.trail[0], dt = e.timeStamp - first.at;
      if (this.trail.length > 1 && dt > 8 && e.timeStamp - this.trail[this.trail.length - 1].at < 60) coast((-(x - first.x) / dt / this.w) * (view.to - view.from));
      return;
    }
    if (e.timeStamp - this.grab.at > 500) return;
    this.tap(x, e);
  }

  private tap(x: number, e: PointerEvent) {
    const t = this.timeAt(x), pps = this.w / (view.to - view.from), reach = (e.pointerType === 'mouse' ? 4 : 14) / pps;
    if (e.timeStamp - this.lastTap.at < 320 && Math.abs(x - this.lastTap.x) < 30) {
      this.lastTap.at = -1e9;
      if ((view.to - view.from) * 0.4 < MIN_SPAN) showAll(); else zoom(0.4, x / this.w);
      return;
    }
    this.lastTap = { x, at: e.timeStamp };
    hover.t = t;
    const near = <T extends { a: number; b: number }>(list: T[]) =>
      list.filter(c => t > c.a - reach && t < c.b + reach).sort((a, b) => Math.abs((a.a + a.b) / 2 - t) - Math.abs((b.a + b.b) / 2 - t))[0];
    const cover = near(covers), r = ride.value!, stop = cover ? null : near(stops.value.map(q => ({ a: q.start - r.t0, b: q.end - r.t0, q }))), found = cover ?? stop;
    if (cover) pickAt(cover.id); else if (stop) pickAt(null, stop.q);
    if (found && (found.b - found.a) * pps < 90) { hover.t = null; focus(found.a, found.b); }
    repaint();
  }

  /** Up and down zooms, sideways moves along. */
  private wheel(e: WheelEvent) {
    const unit = e.deltaMode === 1 ? 24 : 1, dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
    if (!e.ctrlKey && !e.metaKey && dx && (e.shiftKey || Math.abs(dx) > Math.abs(e.deltaY * unit))) {
      e.preventDefault();
      interrupt();
      holdView();
      const by = (dx / this.w) * (view.to - view.from);
      setView(view.from + by, view.to + by);
      return;
    }
    const factor = wheelFactor(e, !zoomed.peek());
    if (factor === null) return;
    e.preventDefault();
    interrupt();
    wheelZoom(factor, this.anchor(e));
  }

  /** The point of the view that stays in place while the wheel zooms: what is under the pointer, in the overview too. */
  private anchor(e: WheelEvent): number {
    const share = clamp((e.clientX - this.left()) / this.w, 0, 1);
    if (!(e.target as Element).closest('.strip')) return share;
    const { lo, hi } = limits(), at = (lo + share * (hi - lo) - view.from) / (view.to - view.from);
    return at >= 0 && at <= 1 ? at : 0.5;
  }

  private key(e: KeyboardEvent) {
    if (e.target !== this.host || e.altKey || e.ctrlKey || e.metaKey) return;
    const span = view.to - view.from, by = { ArrowLeft: -0.15, ArrowRight: 0.15, PageUp: -0.8, PageDown: 0.8 }[e.key];
    if (by) { holdView(); setView(view.from + by * span, view.to + by * span); }
    else if (e.key === '+' || e.key === '=') zoom(0.5);
    else if (e.key === '-') zoom(2);
    else if (e.key === 'Home' || e.key === '0') showAll();
    else return;
    e.preventDefault();
  }

  // --- moving the edges of a pause -------------------------------------------------------------

  private edgeNear(x: number): { id: string; edge: Edge } | null {
    let best: { id: string; edge: Edge } | null = null, reach = 7;
    for (const c of covers) {
      const a = this.xOf(c.a), b = this.xOf(c.b);
      if (b - a < 16) continue;
      if (Math.abs(a - x) < reach) { reach = Math.abs(a - x); best = { id: c.id, edge: 'start' }; }
      if (!c.open && Math.abs(b - x) < reach) { reach = Math.abs(b - x); best = { id: c.id, edge: 'end' }; }
    }
    return best;
  }

  private drag: EdgeDrag | null = null;
  private pull = { x: 0, off: 0 };

  /** Takes hold of an edge. Near the rim the view moves along. */
  private lift(id: string, edge: Edge, x: number) {
    if (!pauses.value.some(p => p.id === id)) return;
    let last = -1;
    const drag = new EdgeDrag(id, edge, () => { still(); this.drag = null; });
    this.drag = drag;
    this.pull = { x, off: this.xOf(drag.start) - x };
    const still = animate(now => {
      const { x } = this.pull, rim = 44, push = x < rim ? (x - rim) / rim : x > this.w - rim ? (x - this.w + rim) / rim : 0;
      if (push && last >= 0 && zoomed.peek()) {
        const by = clamp(push, -1.5, 1.5) * (view.to - view.from) * 0.0008 * Math.min(40, now - last);
        setView(view.from + by, view.to + by);
        this.follow();
      }
      last = now;
      return this.drag === drag;
    });
  }

  private follow() { this.drag?.move(this.timeAt(this.pull.x + this.pull.off), (7 / this.w) * (view.to - view.from)); }

  private edgeKey(e: KeyboardEvent, edge: Edge) {
    const id = selected.value, p = pauses.value.find(q => q.id === id);
    if (!id || !p) return;
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -60, PageUp: 60 }[e.key];
    if (by) nudge(id, edge, p[edge] + by * (e.shiftKey ? 10 : 1));
    else if (e.key === 'Delete' || e.key === 'Backspace') { remove(id); this.host.focus({ preventScroll: true }); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
}

/** The whole ride in small, with a frame around what the timeline shows. */
export class Overview implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d', { alpha: false })!;
  private readonly undo: (() => void)[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private paths: { of: OpenRide; w: number; area: Path2D } | null = null;
  private readonly still = document.createElement('canvas');
  private drawn: Cover[] | null = null;

  constructor(private readonly host: HTMLElement) {
    host.append(this.canvas);
    let grab: { id: number; off: number; moved: boolean } | null = null;
    const timeAt = (e: PointerEvent) => { const { lo, hi } = limits(); return lo + ((e.clientX - this.canvas.getBoundingClientRect().left) / this.w) * (hi - lo); };
    const to = (mid: number) => { const half = (view.to - view.from) / 2; setView(mid - half, mid + half); };
    const events: [string, (e: PointerEvent) => void][] = [
      ['pointerdown', e => {
        if (e.button || !ride.value) return;
        interrupt();
        const t = timeAt(e), inside = t > view.from && t < view.to;
        if (!zoomed.peek()) { const span = Math.max(300, (view.to - view.from) / 8); setView(t - span / 2, t + span / 2); } else if (!inside) to(t);
        holdView();
        grab = { id: e.pointerId, off: inside && zoomed.peek() ? (view.from + view.to) / 2 - t : 0, moved: false };
        this.canvas.setPointerCapture(e.pointerId);
      }],
      ['pointermove', e => { if (grab?.id === e.pointerId) to(timeAt(e) + grab.off); }],
      ['pointerup', () => { grab = null; }],
      ['pointercancel', () => { grab = null; }],
    ];
    for (const [type, f] of events) this.canvas.addEventListener(type, f as EventListener);
    const size = new ResizeObserver(() => {
      this.w = host.clientWidth;
      this.h = host.clientHeight;
      this.dpr = Math.min(3, devicePixelRatio || 1);
      this.canvas.width = this.still.width = Math.round(this.w * this.dpr);
      this.canvas.height = this.still.height = Math.round(this.h * this.dpr);
      this.paths = this.drawn = null;
      this.paint();
    });
    size.observe(host);
    this.undo.push(() => size.disconnect(), addPainter(this));
  }

  destroy() { for (const f of this.undo) f(); this.host.replaceChildren(); }

  /** The ride itself. It only changes when a pause does. */
  private drawStill(r: OpenRide) {
    const ctx = this.still.getContext('2d', { alpha: false })!, { w, h } = this, { lo, hi } = limits(), X = (t: number) => ((t - lo) / (hi - lo)) * w;
    if (this.paths?.of !== r || this.paths.w !== w)
      this.paths = { of: r, w, area: curveOf(r.chart, lo, hi, X, v => h - (Math.min(r.chart.top, v) / r.chart.top) * (h - 8)).area };
    this.drawn = covers;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#26282a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = RIDDEN;
    ctx.fill(this.paths.area);
    for (const c of covers) {
      const a = X(c.a), wide = Math.max(1.5, X(c.b) - a);
      ctx.globalAlpha = c.alpha;
      ctx.fillStyle = '#26282a';
      ctx.fillRect(a, 0, wide, h);
      ctx.fillStyle = 'rgba(255,255,255,.42)';
      ctx.fillRect(a, 4, wide, h - 4);
    }
    const back = new Path2D();
    for (const [from, to] of recovered()) back.rect(X(from), 0, Math.max(2, X(to) - X(from)), h);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.clip(back);
    ctx.fillStyle = '#26282a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = YELLOW;
    ctx.fill(this.paths.area);
    ctx.restore();
  }

  paint() {
    const r = ride.peek(), { ctx, w, h } = this;
    if (!r || !w) return;
    if (this.drawn !== covers) this.drawStill(r);
    const { lo, hi } = limits(), X = (t: number) => ((t - lo) / (hi - lo)) * w;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.still, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!zoomed.peek()) return;
    const a = X(view.from), b = Math.max(a + 6, X(view.to));
    ctx.fillStyle = 'rgba(24,25,26,.62)';
    ctx.fillRect(0, 0, a, h);
    ctx.fillRect(b, 0, w - b, h);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(a + 1, 1, Math.max(4, b - a - 2), h - 2, 5);
    ctx.stroke();
  }
}
