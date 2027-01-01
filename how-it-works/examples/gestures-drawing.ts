/** Drawings in which pauses can be dragged, with the classes from the app. */

import type { OpenRide } from '../../src/engine/engine';
import { nudge } from '../../src/ui/edit';
import { clamp } from '../../src/ui/motion';
import { addPainter } from '../../src/ui/painters';
import { EdgeDrag, NewPauseDrag } from '../../src/ui/pause-drag';
import { type EditablePause, pauses, type Range, ride, selected } from '../../src/ui/store';
import { Drawing } from '../drawing/drawing';
import type { Pen, Stroke } from '../drawing/pen';
import { distance, move, type Point, rectangle, shape } from '../drawing/shapes';
import { forgottenPart } from '../engine/forgotten-part';
import { cafe } from '../figures/cafe';
import { bar } from '../figures/pause-pair';

/** What the last movement of the pointer did. Times are in FIT seconds. */
export interface Trace {
  /** The time under the pointer, and the one that is used instead. */
  pointer: number;
  used: number;
  pause: EditablePause | null;
  countBefore: number;
  count: number;
  state: 'dragging' | 'kept' | 'cancelled';
}

/** The pause around the forgotten part, as it is now. */
function findPause(openRide: OpenRide): EditablePause | null {
  const { source, pause } = forgottenPart(openRide.ride);
  const list = pauses.peek();
  const touches = ({ start, end }: EditablePause) => end > pause.start && start < pause.end;
  return list.find(item => item.source === source) ?? list.find(touches) ?? null;
}

abstract class Panel extends Drawing {
  protected drag: EdgeDrag | NewPauseDrag | null = null;
  protected isTried = false;
  private pausesBefore: EditablePause[] = [];
  private trace: Trace | null = null;

  /** If there is a grip, only that can be dragged. Then touching the canvas scrolls the page. */
  constructor(
    canvas: HTMLCanvasElement,
    private readonly onMove: (trace: Trace) => void,
    protected readonly grip: HTMLElement | null = null,
  ) {
    super(canvas);
    addPainter(this);
    const handle = grip ?? canvas;
    handle.addEventListener('pointerdown', event => {
      if (event.button || !ride.peek()) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      this.isTried = true;
      this.pausesBefore = pauses.peek();
      this.startDrag(this.toPoint(event));
    });
    handle.addEventListener('pointermove', event => {
      if (this.drag) this.moveTo(this.toPoint(event));
    });
    handle.addEventListener('pointerup', () => this.drag?.finish(true));
    handle.addEventListener('pointercancel', () => this.drag?.finish(false));
  }

  private toPoint({ clientX, clientY }: PointerEvent): Point {
    const { left, top } = this.canvas.getBoundingClientRect();
    return [clientX - left, clientY - top];
  }

  protected abstract startDrag(point: Point): void;
  protected abstract moveTo(point: Point): void;

  protected readonly onFinish = () => {
    this.drag = null;
    const isKept = pauses.peek() !== this.pausesBefore;
    if (this.trace) this.onMove({ ...this.trace, state: isKept ? 'kept' : 'cancelled' });
  };

  protected report(pointer: number, used: number, pause: EditablePause | undefined) {
    this.trace = {
      pointer,
      used,
      pause: pause ?? null,
      countBefore: this.pausesBefore.length,
      count: pauses.peek().length,
      state: 'dragging',
    };
    this.onMove(this.trace);
  }

  protected heightFor() {
    return 176;
  }

  /** Lets the grip follow the figure at the end of the pause. */
  protected placeGrip(point: Point | null) {
    if (!this.grip) return;
    this.grip.hidden = !point;
    if (point) this.grip.style.transform = `translate(${point[0] - 24}px,${point[1] - 62}px)`;
  }

  /** The figures at both ends of a pause. The right one wakes up when it is moved. */
  protected drawPair(pen: Pen, left: Point, right: Point, scale: number, time: number) {
    const isHeld = this.drag !== null;
    pen.begin('left');
    pen.at(...left, () => bar(pen, { hasCap: true }), { scale });
    pen.begin('right');
    const look = isHeld
      ? ({
          mood: 'surprised',
          lean: Math.sin(time * 14) * 0.07,
          leftArm: [-9, -10],
          rightArm: [9, -10],
        } as const)
      : {};
    pen.at(...right, () => bar(pen, look), { scale });
  }

  /** An arrow with a text that shows where something can be dragged. */
  protected drawHint(
    pen: Pen,
    [x, y]: Point,
    time: number,
    text: string,
    align: 'left' | 'center' = 'center',
  ) {
    if (this.isTried) return;
    const shift: Point = [x + Math.sin(time * 3) * 3, y];
    pen.begin('hint');
    pen.curve(move(shape('-15,0 0,-1 15,0'), shift), { width: 2 });
    pen.lines(move(shape('9,-5 16,0 9,5'), shift), { width: 2 }, 0.3);
    pen.write(text, align === 'center' ? x : x - 14, y - 10, { size: 7, align });
  }
}

/** Lets the arrow keys move the end of the pause. */
export function moveWithKeys(event: KeyboardEvent) {
  const steps: Record<string, number> = {
    ArrowLeft: -10,
    ArrowDown: -10,
    ArrowRight: 10,
    ArrowUp: 10,
  };
  const step = steps[event.key];
  const pause = ride.peek() && findPause(ride.peek()!);
  if (!step || !pause) return;
  event.preventDefault();
  nudge(pause.id, 'end', pause.end + step);
}

// --- on the timeline -------------------------------------------------------------------------------

/** The highest place of the curve. The pauses are a bit higher. */
const CURVE_TOP = 62;
const PAUSE_TOP = 38;
/** How close to a stop the pointer has to be, in pixels. */
const REACH = 7;

/** The speed over time with the pauses. */
abstract class TimelinePanel extends Panel {
  private get ground() {
    return this.height - 16;
  }

  /** The part of the ride that is shown, in seconds since its start. */
  protected abstract readonly range: Range;

  protected toX(second: number) {
    const { from, to } = this.range;
    return ((second - from) / (to - from)) * this.width;
  }

  protected toSecond(x: number) {
    const { from, to } = this.range;
    return from + (clamp(x, 2, this.width - 2) / this.width) * (to - from);
  }

  /** The reach in seconds. */
  protected get reach() {
    const { from, to } = this.range;
    return (REACH / this.width) * (to - from);
  }

  protected drawCurve(pen: Pen, openRide: OpenRide, hasForgottenPart: boolean) {
    const { range, ground, width } = this;
    const { grey, yellow } = pen.colours;
    pen.begin('curve');
    this.drawArea(pen, openRide, range, grey);
    if (hasForgottenPart) {
      const { pause, rideStart } = forgottenPart(openRide.ride);
      const { t0 } = openRide;
      this.drawArea(pen, openRide, { from: rideStart - t0, to: pause.end - t0 }, yellow);
    }
    pen.curve(this.createCurve(openRide, range), { width: 1.8, wobble: 0.3 });
    pen.line(0, ground, width, ground, { width: 2 });
  }

  private drawArea(pen: Pen, openRide: OpenRide, range: Range, colour: string) {
    const { ground } = this;
    const curve = this.createCurve(openRide, range);
    const [first, last] = [curve[0], curve[curve.length - 1]];
    pen.coverPolygon([[first[0], ground], ...curve, [last[0], ground]], colour);
  }

  private createCurve({ speed: { levels, top } }: OpenRide, { from, to }: Range): Point[] {
    const { range, width, ground } = this;
    const secondsPerPoint = (range.to - range.from) / (width / 4);
    const level = clamp(Math.round(Math.log2(secondsPerPoint)), 0, levels.length - 1);
    const speeds = levels[level];
    const step = 2 ** level;
    const first = Math.floor(from / step);
    const count = Math.ceil(to / step) - first + 1;
    return Array.from({ length: count }, (_, k): Point => {
      const i = clamp(first + k, 0, speeds.length - 1);
      const second = clamp((first + k + 0.5) * step, from, to);
      return [this.toX(second), ground - (speeds[i] / top) * (ground - CURVE_TOP)];
    });
  }

  /** Draws the pauses in view. The pair stands at the ends of the one that can be dragged. */
  protected drawPauses(pen: Pen, { t0 }: OpenRide, ownId: string | undefined, time: number) {
    const { ground, width } = this;
    for (const pause of pauses.peek()) {
      const left = this.toX(pause.start - t0);
      const right = this.toX(pause.end - t0);
      if (right < -20 || left > width + 20) continue;
      const block = rectangle(left, PAUSE_TOP, right, ground);
      pen.begin(`pause ${pause.id}`);
      pen.coverPolygon(block);
      if (right - left > 5) {
        pen.hatch(block, { angle: -0.95, gap: 8, stroke: { width: 1.5 }, loose: 0.8 });
      }
      pen.line(left, PAUSE_TOP, left, ground, { width: 1.8 });
      if (right - left > 4) pen.line(right, PAUSE_TOP, right, ground, { width: 1.8 });
      if (pause.id !== ownId) continue;
      this.drawPair(pen, [left, ground + 4], [right, ground + 4], 1.05, time);
      this.placeGrip([right, ground]);
    }
  }
}

/** Moves the end of the forgotten pause. */
export class EndPanel extends TimelinePanel {
  /** From the pointer to the end of the pause, in pixels. */
  private offset = 0;

  protected get range(): Range {
    const { ride: content, t0 } = ride.peek()!;
    const { start, end } = forgottenPart(content).pause;
    const length = end - start;
    return { from: start - t0 - length * 0.24, to: end - t0 + length * 0.2 };
  }

  protected startDrag([x, y]: Point) {
    const openRide = ride.peek()!;
    const pause = findPause(openRide);
    if (!pause) return;
    this.offset = this.toX(pause.end - openRide.t0) - x;
    this.drag = new EdgeDrag(pause.id, 'end', this.onFinish);
    this.moveTo([x, y]);
  }

  protected moveTo([x]: Point) {
    const drag = this.drag as EdgeDrag;
    const second = this.toSecond(x + this.offset);
    drag.move(second, this.reach);
    const pause = pauses.peek().find(({ id }) => id === drag.id);
    this.report(ride.peek()!.t0 + second, drag.snap(second, this.reach), pause);
  }

  protected draw(pen: Pen, time: number) {
    const openRide = ride.peek();
    if (!openRide) return;
    const pause = findPause(openRide);
    this.drawCurve(pen, openRide, true);
    this.drawPauses(pen, openRide, pause?.id, time);
    if (!pause) {
      this.placeGrip(null);
      return;
    }
    const x = this.toX(pause.end - openRide.t0) + 34;
    this.drawHint(pen, [x, CURVE_TOP - 12], time, 'pull', 'left');
  }
}

/** Draws a new pause, a bit later in the ride. */
export class NewPausePanel extends TimelinePanel {
  protected get range(): Range {
    const { ride: content, t0 } = ride.peek()!;
    const { start, end } = forgottenPart(content).pause;
    const length = end - start;
    return { from: end - t0 + length * 0.75, to: end - t0 + length * 1.75 };
  }

  protected startDrag([x, y]: Point) {
    this.drag = new NewPauseDrag(this.toSecond(x), this.reach, this.onFinish);
    this.moveTo([x, y]);
  }

  protected moveTo([x]: Point) {
    const drag = this.drag!;
    const second = this.toSecond(x);
    drag.move(second, this.reach);
    const used = drag.snap(second, this.reach);
    const pause = pauses.peek().find(({ start, end }) => used >= start - 1 && used <= end + 1);
    this.report(ride.peek()!.t0 + second, used, pause);
  }

  protected draw(pen: Pen, time: number) {
    const openRide = ride.peek();
    if (!openRide) return;
    const own = pauses.peek().find(({ id }) => id === selected.peek());
    const hasSpace = own && this.toX(own.end) - this.toX(own.start) >= 3;
    this.drawCurve(pen, openRide, false);
    this.drawPauses(pen, openRide, hasSpace ? own.id : undefined, time);
    this.drawHint(pen, [this.width * 0.68, CURVE_TOP - 12], time, 'draw here');
  }
}

// --- on the map ------------------------------------------------------------------------------------

/** The part of the route around the pause. */
export class MapPanel extends Panel {
  /** From the pointer to the end of the pause, in pixels. */
  private offset: Point = [0, 0];

  private get range(): Range {
    const { ride: content, t0, length: rideLength } = ride.peek()!;
    const { start, end } = forgottenPart(content).pause;
    const length = end - start;
    return {
      from: Math.max(0, start - t0 - length * 0.3),
      to: Math.min(rideLength - 1, end - t0 + length * 0.12),
    };
  }

  /** Returns a function that converts a second of the ride to a place in the drawing. */
  private createProjection(): (second: number) => Point {
    const { x, y } = ride.peek()!.route;
    const from = Math.ceil(this.range.from);
    const to = Math.floor(this.range.to) + 1;
    const [west, east] = [Math.min(...x.slice(from, to)), Math.max(...x.slice(from, to))];
    const [north, south] = [Math.min(...y.slice(from, to)), Math.max(...y.slice(from, to))];
    // The drawing is wide, so a route that is higher than wide is turned.
    const isTurned = south - north > (east - west) * 1.2;
    const routeWidth = isTurned ? south - north : east - west;
    const routeHeight = isTurned ? east - west : south - north;

    const margin = { left: 30, right: 34, top: 60, bottom: 22 };
    const width = this.width - margin.left - margin.right;
    const height = this.height - margin.top - margin.bottom;
    const scale = Math.min(width / routeWidth, height / routeHeight);
    const left = margin.left + (width - routeWidth * scale) / 2;
    const top = margin.top + (height - routeHeight * scale) / 2;
    return second => {
      const i = Math.round(second);
      const along = isTurned ? y[i] - north : x[i] - west;
      const across = isTurned ? east - x[i] : y[i] - north;
      return [left + along * scale, top + across * scale];
    };
  }

  protected startDrag([x, y]: Point) {
    const openRide = ride.peek()!;
    const pause = findPause(openRide);
    if (!pause) return;
    const [endX, endY] = this.createProjection()(pause.end - openRide.t0);
    this.offset = [endX - x, endY - y];
    this.drag = new EdgeDrag(pause.id, 'end', this.onFinish);
    this.moveTo([x, y]);
  }

  protected moveTo([x, y]: Point) {
    const { t0 } = ride.peek()!;
    const { from, to } = this.range;
    const drag = this.drag as EdgeDrag;
    const project = this.createProjection();
    const target: Point = [x + this.offset[0], y + this.offset[1]];
    const distanceTo = (second: number) => distance(project(second), target);

    let closest = Math.ceil(from);
    for (let second = closest + 1; second <= to; second++) {
      if (distanceTo(second) < distanceTo(closest) - 0.01) closest = second;
    }
    // Like in the app, a stop is a single place on the map, and a pause ends after it.
    const stops = drag.snapTimes
      .map(time => time - t0)
      .filter(second => second >= from && second <= to && distanceTo(second) < 9);
    const used = stops.length ? Math.max(...stops) : closest;
    drag.move(used, 0);
    const pause = pauses.peek().find(({ id }) => id === drag.id);
    this.report(t0 + closest, t0 + used, pause);
  }

  // --- drawing -----------------------------------------------------------------------------------

  protected draw(pen: Pen, time: number) {
    const openRide = ride.peek();
    if (!openRide) return;
    const { range } = this;
    const { t0 } = openRide;
    const { pause: recorded, rideStart } = forgottenPart(openRide.ride);
    const project = this.createProjection();
    this.drawLandscape(pen);
    this.drawRoad(pen, project, { from: rideStart - t0, to: recorded.end - t0 });

    const pause = findPause(openRide);
    if (!pause) {
      this.placeGrip(null);
      return;
    }
    const from = clamp(pause.start - t0, range.from, range.to);
    const to = clamp(pause.end - t0, range.from, range.to);
    drawPausedRoad(pen, this.stretch(project, { from, to }));
    const [cafeX, cafeY] = project(rideStart - t0 - 5);
    pen.begin('café');
    pen.at(cafeX - 34, cafeY + 2, () => cafe(pen, time), { scale: 0.42 });

    const [startX, startY] = project(from);
    const isShort = distance([startX, startY], project(to)) < 20;
    const [endX, endY] = isShort ? [startX + 20, startY] : project(to);
    this.drawPair(pen, [startX, startY + 3], [endX, endY + 3], 0.96, time);
    this.placeGrip([endX, endY + 6]);
    this.drawHint(pen, [endX + 34, endY - 34], time, 'pull', 'left');
  }

  /** The points of a part of the route. */
  private stretch(project: (second: number) => Point, { from, to }: Range): Point[] {
    const step = Math.max(6, (this.range.to - this.range.from) / 40);
    const points: Point[] = [];
    for (let second = from; second < to; second += step) points.push(project(second));
    points.push(project(to));
    return points.filter((point, i) => i === 0 || distance(point, points[i - 1]) > 1.2);
  }

  /** The forgotten part is yellow. */
  private drawRoad(pen: Pen, project: (second: number) => Point, forgotten: Range) {
    const { from, to } = this.range;
    const { page, yellow } = pen.colours;
    const line: Stroke = { wobble: 0.2, taper: [1, 1] };
    pen.begin('road');
    pen.curve(this.stretch(project, { from, to }), { ...line, width: 11 });
    const inside = this.stretch(project, { from: from + 9, to: to - 9 });
    pen.curve(inside, { ...line, width: 7, colour: page });
    pen.curve(this.stretch(project, forgotten), { ...line, width: 6.5, colour: yellow });
  }

  private drawLandscape(pen: Pen) {
    const { width, height } = this;
    const { context, colours } = pen;
    const river: Point[] = [
      [-8, height * 0.62],
      [width * 0.22, height * 0.5],
      [width * 0.45, height * 0.8],
      [width * 0.7, height * 0.66],
      [width + 8, height * 0.9],
    ];
    pen.begin('river');
    context.globalAlpha = 0.8;
    pen.curve(river, { width: 11, colour: colours.blue });
    context.globalAlpha = 1;
    pen.begin('trees');
    for (const [x, y] of shape('0.13,0.9 0.86,0.36 0.93,0.42 0.36,0.3')) {
      pen.at(width * x, height * y, () => drawTree(pen));
    }
  }
}

/** White stripes across a black line. */
function drawPausedRoad(pen: Pen, points: readonly Point[]) {
  if (points.length < 2) return;
  pen.curve(points, { width: 11, wobble: 0.2, taper: [1, 1] });
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const count = Math.max(1, Math.round(distance(points[i - 1], points[i]) / 6));
    for (let k = 0; k < count; k++) {
      const x = ax + ((bx - ax) * k) / count;
      const y = ay + ((by - ay) * k) / count;
      const stripe = { width: 2, colour: pen.colours.page, wobble: 0 };
      pen.line(x - 2.4, y + 3.6, x + 2.4, y - 3.6, stripe);
    }
  }
}

function drawTree(pen: Pen) {
  const crown = shape('-6,-5 -7,-15 0,-21 7,-14 6,-5');
  pen.line(0, 0, 0, -9, { width: 1.5 });
  pen.cover(crown);
  pen.paper(crown, pen.colours.grey, { cut: 7, shift: [1, 0.6] });
  pen.loop(crown, { width: 1.4 });
}
