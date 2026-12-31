/** The speed chart on its strip of road, and everything a pointer can do to it. */

import { effect } from '@preact/signals';
import { h, render } from 'preact';
import { MIN_STOP } from '../core/pauses';
import type { OpenRide } from '../engine/engine';
import { restoredDistance } from '../engine/live';
import { Icon } from './controls';
import { createCurve } from './curve';
import { add, latestEnd, nudge, remove } from './edit';
import {
  clock,
  dayMark,
  miles,
  reach,
  short,
  speed,
  speedScale,
  speedUnit,
  when,
  words,
} from './format';
import { CachedLayer } from './layer';
import { animate, clamp, type Painter } from './motion';
import { interrupt } from './opening';
import { type Edge, EdgeDrag, NewPauseDrag } from './pause-drag';
import {
  addAround,
  addPainter,
  coast,
  covers,
  edition,
  focus,
  holdView,
  hover,
  limits,
  MIN_SPAN,
  point,
  recovered,
  repaint,
  setView,
  showAll,
  view,
  wheelZoom,
  zoom,
  zoomed,
} from './stage';
import { wheelFactor } from './wheel';
import { adding, dragging, pauses, pickAt, ride, selected, stillNear, stops } from './store';

export const ROAD = '#2e3033',
  YELLOW = '#f7b80a';
const RIDDEN = '#5b5f63',
  CURVE = '#e4e5e5',
  CURVE_BACK = '#ffe08a',
  QUIET = '#b9bbbd',
  FONT = '"Sofia Sans", system-ui, sans-serif';
const HEAD = 38,
  AXIS = 28,
  NARROW = 7;

/** How far from the pointer something may be to count as meant, in pixels. */
const MOUSE = 4,
  FINGER = 14;

/** From second `a` to second `b` of the ride. */
interface Stretch {
  a: number;
  b: number;
}

/** The stretch that second `t` lies in, or the closest one less than `far` seconds away. */
function closest<T extends Stretch>(list: T[], t: number, far: number): T | undefined {
  const off = (q: T) => Math.max(q.a - t, t - q.b, 0),
    middle = (q: T) => Math.abs(q.a + q.b - 2 * t);
  return list.filter(q => off(q) < far).sort((p, q) => off(p) - off(q) || middle(p) - middle(q))[0];
}

/** White diagonal bars, as painted on road that must not be driven on. */
function hatch(ctx: CanvasRenderingContext2D, dpr: number): CanvasPattern {
  const size = Math.round(13 * dpr),
    tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const t = tile.getContext('2d')!;
  t.strokeStyle = '#fff';
  t.lineWidth = 2.6 * dpr;
  t.beginPath();
  for (const k of [-1, 0, 1]) {
    t.moveTo((k - 0.25) * size, 1.25 * size);
    t.lineTo((k + 1.25) * size, -0.25 * size);
  }
  t.stroke();
  return ctx.createPattern(tile, 'repeat')!;
}

const TICKS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400,
];

export class Timeline implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly front = this.canvas.getContext('2d', { alpha: false })!;
  /** The chart without the pointer. It stays the same while only the pointer moves. */
  private readonly chart = new CachedLayer();
  private readonly ctx = this.chart.context;
  private readonly edges: Record<Edge, { box: HTMLElement; time: HTMLElement; shown: string }>;
  private readonly bin = document.createElement('button');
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
      const box = document.createElement('div'),
        grip = document.createElement('i'),
        time = document.createElement('b');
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
    this.bin.type = 'button';
    this.bin.className = 'bin';
    this.bin.title = 'Remove this pause';
    this.bin.setAttribute('aria-label', 'Remove this pause');
    this.bin.hidden = true;
    this.bin.addEventListener('click', () => {
      if (selected.value) remove(selected.value);
      host.focus({ preventScroll: true });
    });
    render(h(Icon, { name: 'bin' }), this.bin);
    host.append(this.bin);

    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement,
      type: K,
      f: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, f, options);
      this.undo.push(() => el.removeEventListener(type, f, options));
    };
    on(host, 'pointerdown', e => this.down(e));
    on(host, 'pointermove', e => this.move(e));
    on(host, 'pointerup', e => this.up(e, false));
    on(host, 'pointercancel', e => this.up(e, true));
    on(host, 'pointerleave', e => {
      if (e.pointerType === 'mouse' && !this.fingers.size) {
        this.near = 0;
        this.mouse = null;
        this.draws = false;
        point(null);
      }
    });
    // The whole band answers to the wheel, with its tools and the small overview.
    on(host.parentElement ?? host, 'wheel', e => this.wheel(e), { passive: false });
    on(host, 'keydown', e => this.key(e));
    // Safari reports trackpad pinches with events of its own.
    let start = { span: 1, t: 0, f: 0.5 };
    const pinch = (type: string, f: (e: Event & { scale: number; clientX: number }) => void) => {
      const g = (e: Event) => {
        e.preventDefault();
        if (!this.fingers.size) f(e as Event & { scale: number; clientX: number });
      };
      host.addEventListener(type, g, { passive: false });
      this.undo.push(() => host.removeEventListener(type, g));
    };
    pinch('gesturestart', e => {
      interrupt();
      holdView();
      const x = e.clientX - this.left();
      start = { span: view.to - view.from, t: this.timeAt(x), f: x / this.w };
    });
    pinch('gesturechange', e => {
      const span = start.span / e.scale;
      setView(start.t - start.f * span, start.t + (1 - start.f) * span);
    });

    const size = new ResizeObserver(() => {
      this.resize();
      this.paint();
    });
    size.observe(host);
    this.undo.push(
      () => size.disconnect(),
      addPainter(this),
      effect(() => {
        void selected.value;
        void miles.value;
        repaint();
      }),
      effect(() => {
        host.classList.toggle('adding', adding.value);
        if (adding.value) hover.t = null;
        repaint();
      }),
    );
    // Shift draws as well. The cursor should say so before the mouse moves. Only keys that do something on their own bring up the frame that shows the focus.
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && this.mouse && !this.fingers.size)
        this.look(this.mouse, e.type === 'keydown');
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) host.classList.remove('pressed');
    };
    for (const type of ['keydown', 'keyup'] as const) {
      addEventListener(type, keys, true);
      this.undo.push(() => removeEventListener(type, keys, true));
    }
    void document.fonts?.ready.then(() => {
      this.flag = 0;
      repaint();
    });
  }

  destroy() {
    for (const f of this.undo) f();
    this.host.replaceChildren();
  }

  private resize() {
    this.w = this.host.clientWidth;
    this.h = this.host.clientHeight;
    this.dpr = Math.min(3, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.chart.resize(this.canvas.width, this.canvas.height);
    this.bars = hatch(this.ctx, this.dpr);
  }

  private left() {
    return this.canvas.getBoundingClientRect().left;
  }
  private timeAt(x: number) {
    return view.from + (x / this.w) * (view.to - view.from);
  }
  private xOf(t: number) {
    return ((t - view.from) / (view.to - view.from)) * this.w;
  }

  // --- drawing ---------------------------------------------------------------------------------

  paint() {
    const r = ride.peek(),
      { front, h } = this;
    if (!r || !this.w || !h) return;
    const X = (t: number) => this.xOf(t),
      floor = h - AXIS,
      scale = (floor - HEAD) / r.speed.top,
      Y = (v: number) => floor - Math.min(r.speed.top, v) * scale;
    this.chart.drawOn(front, edition, () => {
      this.paintChart(r, X, Y, floor, scale);
      this.placeEdges(r, X);
    });
    front.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.offer = hover.t === null || dragging.peek() ? null : this.offerAt(hover.t);
    if (this.offer) this.paintOffer(this.offer, X, floor);
    else this.paintHover(r, X, Y, floor);
    if (adding.peek() && hover.t === null && !dragging.peek())
      this.plate('Drag over the timeline to add a pause', this.w / 2);
  }

  private paintChart(
    r: OpenRide,
    X: (t: number) => number,
    Y: (v: number) => number,
    floor: number,
    scale: number,
  ) {
    const { ctx, w, h } = this,
      { line: curve, area } = createCurve(r.speed.levels, view.from, view.to, X, Y);
    if (r !== this.of) {
      this.of = r;
      this.anchors.clear();
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ROAD;
    ctx.fillRect(0, 0, w, h);
    ctx.lineJoin = 'bevel';

    // Speed lines, every 10 units or as many as leave room for their labels.
    const lines: [y: number, label: string][] = [],
      per = 1 / speedScale(),
      every = [10, 20, 50].find(v => v * per * scale >= 21) ?? 100;
    for (let v = every; v * per < r.speed.top * 0.98; v += every)
      lines.push([Math.round(Y(v * per)) + 0.5, String(v)]);
    ctx.fillStyle = 'rgba(255,255,255,.09)';
    for (const [y] of lines) ctx.fillRect(0, y - 0.5, w, 1);

    ctx.fillStyle = RIDDEN;
    ctx.fill(area);
    ctx.strokeStyle = CURVE;
    ctx.lineWidth = 1.5;
    ctx.stroke(curve);

    // Riding that came back is painted over in yellow.
    const back = new Path2D(),
      hills = new Path2D(),
      line = new Path2D();
    let any = false;
    for (const [from, to] of recovered()) {
      const a = X(from),
        b = X(to);
      if (b < 0 || a > w) continue;
      const part = createCurve(
        r.speed.levels,
        Math.max(from, view.from),
        Math.min(to, view.to),
        X,
        Y,
      );
      back.rect(a, 0, Math.max(1, b - a), floor);
      hills.addPath(part.area);
      line.addPath(part.line);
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
    this.paintLabels(r, X, floor, scale);

    ctx.font = `500 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach(([y, text], i) =>
      this.text(i === lines.length - 1 ? `${text} ${speedUnit()}` : text, 12, y - 10, '#d3d5d6'),
    );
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
    const { ctx, w } = this,
      top = HEAD - 8,
      high = floor - top,
      tile = Math.round(13 * this.dpr) / this.dpr,
      chosen = selected.peek();
    for (const c of covers) {
      const a = X(c.a),
        b = X(c.b);
      if (b < 0 || a > w) continue;
      ctx.globalAlpha = c.alpha;
      if (b - a < NARROW) {
        ctx.fillStyle = '#a9acae';
        ctx.fillRect(a, top, Math.max(1.5, b - a), high);
        continue;
      }
      const l = Math.max(-4, a),
        wide = Math.min(w + 4, b) - l;
      ctx.fillStyle = 'rgba(31,33,35,.8)';
      ctx.fillRect(l, top, wide, high);
      if (!this.anchors.has(c.id)) this.anchors.set(c.id, c.a);
      this.bars!.setTransform(
        new DOMMatrix([1 / this.dpr, 0, 0, 1 / this.dpr, X(this.anchors.get(c.id)!) % tile, 0]),
      );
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
  private paintLabels(r: OpenRide, X: (t: number) => number, floor: number, scale: number) {
    const { ctx, w } = this,
      y = floor - 20;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `650 15px ${FONT}`;
    const middle = (a: number, b: number) => (Math.max(a, 0) + Math.min(b, w)) / 2,
      room = (a: number, b: number) => Math.min(b, w) - Math.max(a, 0);
    for (const c of covers) {
      const a = X(c.a),
        b = X(c.b);
      if (room(a, b) < 52) continue;
      const time = short(c.b - c.a),
        text = room(a, b) > 104 ? `Paused ${time}` : time;
      ctx.globalAlpha = c.alpha;
      this.text(text, middle(a, b), y, '#fff', '#212325', 5);
    }
    ctx.globalAlpha = 1;
    // Long stops the timer ran through get a line on the ground, and their length where it fits.
    for (const q of stops.peek()) {
      const from = q.start - r.t0,
        to = q.end - r.t0,
        a = X(from),
        b = X(to);
      if (b < 0 || a > w || covers.some(c => c.alpha > 0.5 && c.a < to - 1 && c.b > from + 1))
        continue;
      ctx.fillStyle = '#fff';
      ctx.fillRect(a, floor - 5, Math.max(2, b - a), 5);
      const length = short(to - from);
      if (room(a, b) > 56)
        this.text(
          room(a, b) > 118 ? `Stopped ${length}` : length,
          middle(a, b),
          y - 2,
          '#fff',
          ROAD,
          5,
        );
    }
    if (floor < HEAD + 60) return;
    for (const [from, to] of recovered()) {
      const metres = restoredDistance(r, r.t0 + from, r.t0 + to),
        x = middle(X(from), X(to));
      if (room(X(from), X(to)) < 58 || metres < 10) continue;
      // Black on yellow, or white where the rider was too slow for the yellow to reach that high.
      if (this.lowest(r, x - 26, x + 26) * scale > floor - y + 11) {
        ctx.fillStyle = '#000';
        ctx.fillText(reach(metres), x, y);
      } else this.text(reach(metres), x, y, '#fff', ROAD, 5);
    }
  }

  /** The lowest speed between two places on the chart. */
  private lowest(r: OpenRide, x1: number, x2: number): number {
    const { levels } = r.speed,
      from = this.timeAt(x1),
      to = this.timeAt(x2),
      k = clamp(Math.floor(Math.log2((to - from) / 32)), 0, levels.length - 1),
      v = levels[k],
      step = 2 ** k;
    let low = Infinity;
    for (let i = Math.max(0, Math.floor(from / step)); i <= Math.min(v.length - 1, to / step); i++)
      low = Math.min(low, v[i]);
    return low;
  }

  private paintClock(r: OpenRide, X: (t: number) => number, floor: number) {
    const { ctx, w } = this,
      pps = w / (view.to - view.from);
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    ctx.fillRect(0, floor, w, 1);
    const step = TICKS.find(s => s * pps >= (s < 60 ? 88 : 72)) ?? 86400;
    ctx.textAlign = 'center';
    ctx.font = `500 13px ${FONT}`;
    for (
      let c = Math.ceil((r.clock0 + view.from) / step) * step;
      c <= r.clock0 + view.to;
      c += step
    ) {
      const t = c - r.clock0,
        x = X(t);
      if (t < 0 || t > r.length || x < 22 || x > w - 22) continue;
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillRect(Math.round(x), floor, 1, 5);
      const midnight = c % 86400 === 0;
      ctx.fillStyle = midnight ? '#fff' : QUIET;
      ctx.fillText(midnight ? dayMark(r, r.t0 + t) : clock(r, r.t0 + t, step < 60), x, floor + 17);
    }
  }

  private paintHover(
    r: OpenRide,
    X: (t: number) => number,
    Y: (v: number) => number,
    floor: number,
  ) {
    if (hover.t === null || dragging.peek()) return;
    const { front: ctx, w } = this,
      i = Math.floor(clamp(hover.t, 0, r.length - 1)),
      x = X(i + 0.5);
    if (x < 0 || x > w) return;
    const v = r.speed.levels[0][i],
      text = `${when(r, r.t0 + i)}   ${this.draws ? 'Drag to add a pause' : `${speed(v)} ${speedUnit()}`}`;
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(Math.round(x), HEAD - 8, 1, floor - HEAD + 8);
    ctx.beginPath();
    ctx.arc(x, Y(v), 4.5, 0, 7);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ROAD;
    ctx.stroke();
    this.plate(text, x);
  }

  /** Where the times of the chosen pause stand, in pixels. */
  private times: Stretch[] = [];

  /** Says above the chart what is under the pointer, or what a press would do. Keeps clear of the times of the chosen pause. */
  private plate(text: string, x: number) {
    const ctx = this.front;
    ctx.font = `600 14px ${FONT}`;
    const half = ctx.measureText(text).width / 2 + 10,
      least = half + 6,
      most = this.w - half - 6;
    const free = (at: number) =>
      at >= least &&
      at <= most &&
      this.times.every(q => at + half < q.a - 3 || at - half > q.b + 3);
    const at =
      [x, least, most, ...this.times.flatMap(q => [q.a - half - 4, q.b + half + 4])]
        .filter(free)
        .sort((p, q) => Math.abs(p - x) - Math.abs(q - x))[0] ?? clamp(x, least, most);
    ctx.fillStyle = '#101112';
    ctx.beginPath();
    ctx.roundRect(at - half, 3, half * 2, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, at, 16.5);
  }

  /** The outline of the pause that a press would add. */
  private paintOffer({ a, b }: Stretch, X: (t: number) => number, floor: number) {
    const { front: ctx, w } = this,
      top = HEAD - 8,
      high = floor - top,
      l = Math.max(-4, X(a)),
      wide = Math.max(3, Math.min(w + 4, X(b)) - l),
      x = l + wide / 2,
      y = top + high / 2;
    ctx.fillStyle = `rgba(255,255,255,${wide < 9 ? 0.6 : 0.13})`;
    ctx.fillRect(l, top, wide, high);
    ctx.strokeStyle = '#fff';
    if (wide >= 9) {
      ctx.lineCap = 'butt';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(l + 0.75, top + 0.75, wide - 1.5, high - 1.5);
      ctx.setLineDash([]);
    }
    if (wide >= 34) {
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 8, y);
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x, y + 8);
      ctx.stroke();
    }
    this.plate(`${this.near === FINGER ? 'Tap' : 'Click'} to add a pause of ${words(b - a)}`, x);
  }

  /** Keeps the two handles on the edges of the selected pause, and their times apart and inside the view. */
  private placeEdges(r: OpenRide, X: (t: number) => number) {
    // While a new pause is about to be drawn, the chosen one steps back.
    const c =
        adding.peek() && !dragging.peek() ? undefined : covers.find(x => x.id === selected.peek()),
      at = { start: c ? X(c.a) : 0, end: c ? X(c.b) : 0 };
    const shown = (['start', 'end'] as const).filter(which => {
      const x = at[which],
        show =
          !!c &&
          at.end - at.start >= 10 &&
          x >= -2 &&
          x <= this.w + 2 &&
          !(which === 'end' && c.open);
      if (this.edges[which].box.hidden === show) this.edges[which].box.hidden = !show;
      return show;
    });
    // Out of the way while something is being pulled.
    const bin =
      !!c && !dragging.peek() && at.end - at.start >= 10 && at.end > 0 && at.start < this.w;
    if (this.bin.hidden === bin) this.bin.hidden = !bin;
    this.times = [];
    if (!c || !(shown.length || bin)) return;
    for (const which of shown) {
      const e = this.edges[which],
        t = which === 'start' ? c.a : c.b,
        time = clock(r, r.t0 + t);
      e.box.style.transform = `translate3d(${at[which]}px,0,0)`;
      if (time === e.shown) continue;
      e.shown = e.time.textContent = time;
      e.box.setAttribute('aria-valuetext', time);
      e.box.setAttribute('aria-valuenow', String(Math.round(t)));
      e.box.setAttribute('aria-valuemin', '0');
      e.box.setAttribute('aria-valuemax', String(r.length));
    }
    // Outside the pause if there is room, otherwise pushed along.
    const wide = shown.length
        ? (this.flag ||= this.edges[shown[0]].time.offsetWidth)
        : this.flag || 66,
      rim = this.w - wide - 4;
    let a = clamp(at.start - wide + 1, 4, rim),
      b = clamp(at.end - 1, 4, rim);
    if (shown.length === 2 && b < a + wide + 4) {
      b = Math.min(rim, a + wide + 4);
      a = Math.min(a, b - wide - 4);
    }
    this.edges.start.time.style.transform = `translate3d(${a - at.start}px,0,0)`;
    this.edges.end.time.style.transform = `translate3d(${b - at.end}px,0,0)`;
    this.bin.style.transform = `translate3d(${b + wide / 2}px,0,0)`;
    this.times = shown.map(which =>
      which === 'start' ? { a, b: a + wide } : { a: b, b: b + wide },
    );
  }
  private flag = 0;

  // --- moving the view, adding pauses ----------------------------------------------------------

  /** Where each finger or the mouse is while pressed. */
  private fingers = new Map<number, number>();
  private grab = { t: 0, x: 0, y: 0, at: 0, moved: false, draws: false };
  private pinch: { t1: number; t2: number } | null = null;
  private trail: { x: number; at: number }[] = [];
  private lastTap = { x: 0, at: -1e9 };

  private down(e: PointerEvent) {
    if (e.button || !ride.value || this.bin.contains(e.target as Node)) return;
    interrupt();
    holdView();
    this.host.classList.add('pressed');
    const x = e.clientX - this.left(),
      handle = (e.target as Element).closest<HTMLElement>('.edge');
    this.host.setPointerCapture(e.pointerId);
    this.fingers.set(e.pointerId, x);
    // A second finger always means zooming, even if the first one came down on a handle.
    if (this.fingers.size > 1) {
      this.letGo(false);
      this.regrab(e);
      return;
    }
    const near =
      handle && selected.value
        ? { id: selected.value, edge: handle.dataset.edge as Edge }
        : e.pointerType === 'mouse' && !this.onClock(e) && !adding.value
          ? this.edgeNear(x)
          : null;
    if (!near) {
      this.regrab(e);
      return;
    }
    e.preventDefault();
    if (pauses.value.some(p => p.id === near.id))
      this.lift(new EdgeDrag(near.id, near.edge, this.dropped), x);
    this.edges[near.edge].box.focus({ preventScroll: true });
  }

  private regrab(e: PointerEvent) {
    const xs = [...this.fingers.values()];
    this.pinch = xs.length === 2 ? { t1: this.timeAt(xs[0]), t2: this.timeAt(xs[1]) } : null;
    this.grab = {
      t: this.timeAt(xs[0]),
      x: xs[0],
      y: e.clientY,
      at: e.timeStamp,
      moved: xs.length > 1 || (this.grab.moved && this.fingers.size > 1),
      draws: xs.length === 1 && this.drawsAt(e, e.shiftKey),
    };
    this.trail = [{ x: xs[0], at: e.timeStamp }];
  }

  /** Whether the pointer is on the times below the chart. */
  private onClock(e: PointerEvent) {
    return e.clientY - this.canvas.getBoundingClientRect().top > this.h - AXIS;
  }

  /** Seconds per pixel. */
  private get per() {
    return (view.to - view.from) / this.w;
  }
  private coverAt(t: number, px: number) {
    return closest(covers, t, px * this.per);
  }

  /** How close a standstill has to be to be offered as a pause, in pixels. Zero while the pointer is elsewhere or means something else. */
  private near = 0;
  /** What is outlined right now. */
  private offer: Stretch | null = null;

  /** The standstill at second `t`, cut to the room between the pauses around it. */
  private offerAt(t: number): Stretch | null {
    const r = ride.peek(),
      { near, per } = this;
    if (!r || !near) return null;
    let from = 0,
      to = latestEnd() - r.t0;
    for (const p of pauses.peek()) {
      const a = p.start - r.t0,
        b = p.end - r.t0;
      if (t >= a && t < b) return null;
      if (b <= t) from = Math.max(from, b);
      else to = Math.min(to, a);
    }
    // Long stops are marked on the ground and may be thin. Of the short ones, only those count that can be seen.
    const long = stops.peek().map(q => ({ a: q.start - r.t0, b: q.end - r.t0 })),
      all = stillNear(t, near * per)
        .filter(q => q.end - q.start > 5 * per)
        .map(q => ({ a: q.start, b: q.end }));
    const q = closest(long, t, near * per) ?? closest(all, t, near * per);
    if (!q) return null;
    const a = Math.max(from, q.a),
      b = Math.min(to, q.b);
    return b - a >= MIN_STOP ? { a, b } : null;
  }

  /** Whether a drag from here draws a pause, or extends the one it starts on. Otherwise it moves the view, as it always does on the clock. */
  private drawsAt(e: PointerEvent, shift: boolean) {
    return (adding.peek() || shift) && !this.onClock(e);
  }

  /** Where the mouse was seen last, and whether it would draw there. */
  private mouse: PointerEvent | null = null;
  private draws = false;

  /** Follows the mouse, and shows with the cursor what a press would do. */
  private look(e: PointerEvent, shift = e.shiftKey) {
    const x = e.clientX - this.left(),
      t = this.timeAt(x),
      on = e.target as Element,
      bin = this.bin.contains(on),
      clock = this.onClock(e);
    const edge = on.closest('.edge')
      ? selected.peek()
      : clock || adding.peek()
        ? null
        : this.edgeNear(x)?.id;
    this.mouse = e;
    this.draws = !bin && !edge && this.drawsAt(e, shift);
    this.near = bin || clock || edge ? 0 : MOUSE;
    // The ends of the chosen pause say themselves what time it is there.
    point(bin || (edge && edge === selected.peek()) ? null : t);
    this.canvas.style.cursor = edge
      ? 'ew-resize'
      : !clock && this.offerAt(t)
        ? 'pointer'
        : this.draws
          ? 'crosshair'
          : zoomed.peek()
            ? 'grab'
            : !clock && this.coverAt(t, MOUSE)
              ? 'pointer'
              : 'default';
  }

  private move(e: PointerEvent) {
    const x = e.clientX - this.left();
    if (!this.fingers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') this.look(e);
      return;
    }
    this.fingers.set(e.pointerId, x);
    if (this.drag) {
      this.pull.x = x;
      this.follow();
      return;
    }
    if (this.pinch) {
      const [x1, x2] = [...this.fingers.values()],
        { t1, t2 } = this.pinch;
      if (Math.abs(x2 - x1) < 12) return;
      const pps = Math.abs((x2 - x1) / (t2 - t1 || 1e-6)),
        { lo, hi } = limits(),
        span = clamp(this.w / pps, MIN_SPAN, hi - lo);
      const from = (t1 + t2) / 2 - ((x1 + x2) / 2 / this.w) * span;
      setView(from, from + span);
      return;
    }
    if (!this.grab.moved && Math.hypot(x - this.grab.x, e.clientY - this.grab.y) < 5) return;
    if (this.grab.draws && !this.grab.moved) {
      if (Math.abs(x - this.grab.x) < 5) return;
      this.canvas.style.cursor = 'ew-resize';
      this.lift(new NewPauseDrag(this.grab.t, 7 * this.per, this.dropped), x, 0);
      this.follow();
      return;
    }
    if (!this.grab.moved) {
      this.grab.moved = true;
      this.grab.t = this.timeAt(x);
      hover.t = null;
    }
    if (e.pointerType === 'mouse') this.canvas.style.cursor = 'grabbing';
    const span = view.to - view.from,
      from = this.grab.t - (x / this.w) * span;
    setView(from, from + span);
    this.trail.push({ x, at: e.timeStamp });
    while (this.trail.length > 2 && e.timeStamp - this.trail[0].at > 90) this.trail.shift();
  }

  private up(e: PointerEvent, cancelled: boolean) {
    if (!this.fingers.delete(e.pointerId)) return;
    const x = e.clientX - this.left();
    // Back where it started, a new pause is not wanted after all.
    if (this.drag) {
      this.letGo(
        !cancelled &&
          !(this.drag instanceof NewPauseDrag && Math.abs(x - this.xOf(this.drag.startSecond)) < 5),
      );
      return;
    }
    if (this.fingers.size) {
      this.regrab(e);
      this.grab.moved = true;
      return;
    }
    this.pinch = null;
    if (cancelled) return;
    if (this.grab.moved) {
      const first = this.trail[0],
        dt = e.timeStamp - first.at;
      if (
        this.trail.length > 1 &&
        dt > 8 &&
        e.timeStamp - this.trail[this.trail.length - 1].at < 60
      )
        coast((-(x - first.x) / dt / this.w) * (view.to - view.from));
      return;
    }
    if (e.pointerType !== 'mouse' && e.timeStamp - this.grab.at > 500) return;
    this.tap(x, e);
  }

  private tap(x: number, e: PointerEvent) {
    const t = this.timeAt(x),
      touch = e.pointerType !== 'mouse',
      px = touch ? FINGER : MOUSE;
    if (e.timeStamp - this.lastTap.at < 320 && Math.abs(x - this.lastTap.x) < 30) {
      this.lastTap.at = -1e9;
      if ((view.to - view.from) * 0.4 < MIN_SPAN) showAll();
      else zoom(0.4, x / this.w);
      return;
    }
    this.lastTap = { x, at: e.timeStamp };
    if (touch) this.near = this.onClock(e) ? 0 : px;
    // A press adds what is outlined already. A finger, which cannot point without pressing, brings up the outline first.
    const seen = this.offer,
      offer = this.offerAt(t),
      r = ride.value!;
    if (offer && seen && offer.a === seen.a && offer.b === seen.b) {
      pickAt(add({ start: r.t0 + offer.a, end: r.t0 + offer.b }).id);
      return;
    }
    // Someone who asked for a pause and then presses instead of dragging gets one to adjust.
    const cover = this.coverAt(t, px);
    if (!offer && !cover && adding.value && this.grab.draws) {
      pickAt(addAround(t).id);
      return;
    }
    hover.t = t;
    const stop = cover
        ? null
        : closest(
            stops.value.map(q => ({ a: q.start - r.t0, b: q.end - r.t0, q })),
            t,
            px * this.per,
          ),
      found = cover ?? stop;
    if (cover) pickAt(cover.id);
    else if (stop) pickAt(null, stop.q);
    if (found && found.b - found.a < 90 * this.per) {
      hover.t = null;
      focus(found.a, found.b);
    }
    repaint();
  }

  /** Up and down zooms, sideways moves along. */
  private wheel(e: WheelEvent) {
    const unit = e.deltaMode === 1 ? 24 : 1,
      dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      dx &&
      (e.shiftKey || Math.abs(dx) > Math.abs(e.deltaY * unit))
    ) {
      e.preventDefault();
      interrupt();
      holdView();
      const by = (dx / this.w) * (view.to - view.from);
      setView(view.from + by, view.to + by);
      return;
    }
    const factor = wheelFactor(e);
    if (factor === null) return;
    e.preventDefault();
    interrupt();
    if (factor < 1 || zoomed.peek()) wheelZoom(factor, this.anchor(e));
  }

  /** The point of the view that stays in place while the wheel zooms: what is under the pointer, in the overview too. */
  private anchor(e: WheelEvent): number {
    const share = clamp((e.clientX - this.left()) / this.w, 0, 1);
    if (!(e.target as Element).closest('.strip')) return share;
    const { lo, hi } = limits(),
      at = (lo + share * (hi - lo) - view.from) / (view.to - view.from);
    return at >= 0 && at <= 1 ? at : 0.5;
  }

  private key(e: KeyboardEvent) {
    if (e.target !== this.host || e.altKey || e.ctrlKey || e.metaKey) return;
    const span = view.to - view.from,
      by = { ArrowLeft: -0.15, ArrowRight: 0.15, PageUp: -0.8, PageDown: 0.8 }[e.key];
    if (by) {
      holdView();
      setView(view.from + by * span, view.to + by * span);
    } else if (e.key === '+' || e.key === '=') zoom(0.5);
    else if (e.key === '-') zoom(2);
    else if (e.key === 'Home' || e.key === '0') showAll();
    else return;
    e.preventDefault();
  }

  // --- moving the edges of a pause -------------------------------------------------------------

  private edgeNear(x: number): { id: string; edge: Edge } | null {
    let best: { id: string; edge: Edge } | null = null,
      reach = 7;
    for (const c of covers) {
      const a = this.xOf(c.a),
        b = this.xOf(c.b);
      if (b - a < 16) continue;
      if (Math.abs(a - x) < reach) {
        reach = Math.abs(a - x);
        best = { id: c.id, edge: 'start' };
      }
      if (!c.open && Math.abs(b - x) < reach) {
        reach = Math.abs(b - x);
        best = { id: c.id, edge: 'end' };
      }
    }
    return best;
  }

  private drag: EdgeDrag | NewPauseDrag | null = null;
  private pull = { x: 0, off: 0 };
  /** Escape ends a pull while the button is still down. Until it comes up, the mouse only looks. */
  private dropped = () => {
    if (this.drag) this.fingers.clear();
    this.drag = null;
  };
  private letGo(keep: boolean) {
    const { drag } = this;
    this.drag = null;
    drag?.finish(keep);
  }

  /** Lets an edge or a new pause follow the pointer. Near the rim the view moves along. */
  private lift(drag: EdgeDrag | NewPauseDrag, x: number, off = this.xOf(drag.startSecond) - x) {
    let last = -1;
    this.drag = drag;
    this.pull = { x, off };
    animate(now => {
      if (this.drag !== drag) return false;
      const { x } = this.pull,
        rim = 44,
        push = x < rim ? (x - rim) / rim : x > this.w - rim ? (x - this.w + rim) / rim : 0;
      if (push && last >= 0 && zoomed.peek()) {
        const by =
          clamp(push, -1.5, 1.5) * (view.to - view.from) * 0.0008 * Math.min(40, now - last);
        setView(view.from + by, view.to + by);
        this.follow();
      }
      last = now;
      return true;
    });
  }

  private follow() {
    this.drag?.move(this.timeAt(this.pull.x + this.pull.off), 7 * this.per);
  }

  private edgeKey(e: KeyboardEvent, edge: Edge) {
    const id = selected.value,
      p = pauses.value.find(q => q.id === id);
    if (!id || !p) return;
    const by = {
      ArrowLeft: -1,
      ArrowDown: -1,
      ArrowRight: 1,
      ArrowUp: 1,
      PageDown: -60,
      PageUp: 60,
    }[e.key];
    if (by) nudge(id, edge, p[edge] + by * (e.shiftKey ? 10 : 1));
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      remove(id);
      this.host.focus({ preventScroll: true });
    } else return;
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
  /** The ride without the frame around the visible part. It only changes when a pause does. */
  private readonly small = new CachedLayer();

  constructor(private readonly host: HTMLElement) {
    host.append(this.canvas);
    let grab: { id: number; off: number; moved: boolean } | null = null;
    const timeAt = (e: PointerEvent) => {
      const { lo, hi } = limits();
      return lo + ((e.clientX - this.canvas.getBoundingClientRect().left) / this.w) * (hi - lo);
    };
    const to = (mid: number) => {
      const half = (view.to - view.from) / 2;
      setView(mid - half, mid + half);
    };
    const events: [string, (e: PointerEvent) => void][] = [
      [
        'pointerdown',
        e => {
          if (e.button || !ride.value) return;
          interrupt();
          const t = timeAt(e),
            inside = t > view.from && t < view.to;
          if (!zoomed.peek()) {
            const span = Math.max(300, (view.to - view.from) / 8);
            setView(t - span / 2, t + span / 2);
          } else if (!inside) to(t);
          holdView();
          grab = {
            id: e.pointerId,
            off: inside && zoomed.peek() ? (view.from + view.to) / 2 - t : 0,
            moved: false,
          };
          this.canvas.setPointerCapture(e.pointerId);
        },
      ],
      [
        'pointermove',
        e => {
          if (grab?.id === e.pointerId) to(timeAt(e) + grab.off);
        },
      ],
      [
        'pointerup',
        () => {
          grab = null;
        },
      ],
      [
        'pointercancel',
        () => {
          grab = null;
        },
      ],
    ];
    for (const [type, f] of events) this.canvas.addEventListener(type, f as EventListener);
    const size = new ResizeObserver(() => {
      this.w = host.clientWidth;
      this.h = host.clientHeight;
      this.dpr = Math.min(3, devicePixelRatio || 1);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.small.resize(this.canvas.width, this.canvas.height);
      this.paths = null;
      this.paint();
    });
    size.observe(host);
    this.undo.push(() => size.disconnect(), addPainter(this));
  }

  destroy() {
    for (const f of this.undo) f();
    this.host.replaceChildren();
  }

  private paintRide(r: OpenRide) {
    const { w, h } = this,
      ctx = this.small.context,
      { lo, hi } = limits(),
      X = (t: number) => ((t - lo) / (hi - lo)) * w;
    if (this.paths?.of !== r || this.paths.w !== w)
      this.paths = {
        of: r,
        w,
        area: createCurve(
          r.speed.levels,
          lo,
          hi,
          X,
          v => h - (Math.min(r.speed.top, v) / r.speed.top) * (h - 8),
        ).area,
      };
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#26282a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = RIDDEN;
    ctx.fill(this.paths.area);
    for (const c of covers) {
      const a = X(c.a),
        wide = Math.max(1.5, X(c.b) - a);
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
    const r = ride.peek(),
      { ctx, w, h } = this;
    if (!r || !w) return;
    this.small.drawOn(ctx, covers, () => this.paintRide(r));
    const { lo, hi } = limits(),
      X = (t: number) => ((t - lo) / (hi - lo)) * w;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!zoomed.peek()) return;
    const a = X(view.from),
      b = Math.max(a + 6, X(view.to));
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
