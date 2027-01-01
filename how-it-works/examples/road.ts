import { speed as formatSpeed, speedUnit } from '../../src/ui/format';
import { clamp, mix } from '../../src/ui/motion';
import { addPainter, hover, setHover, version } from '../../src/ui/painters';
import { held } from '../../src/ui/pause-drag';
import { type ShownPause, shownPauses } from '../../src/ui/stage';
import { dragging, pauses, type Range, ride, selected } from '../../src/ui/store';
import { view } from '../../src/ui/view';
import { Backdrop } from '../drawing/backdrop';
import { Drawing } from '../drawing/drawing';
import { noise } from '../drawing/noise';
import type { Pen } from '../drawing/pen';
import { type Point, shape } from '../drawing/shapes';
import { cafe, restingCyclist } from '../figures/cafe';
import { cyclist, WHEEL_RADIUS } from '../figures/cyclist';
import { pairOnRack, pausePair, sleepingPair } from '../figures/pause-pair';
import { shadow, townSign } from '../figures/scenery';

/** The rider crosses the strip in about this many seconds. */
const CROSSING = 17;

/**
 * The strip above the timeline. The rider rides along the time axis, and the signs stand at the
 * ends of the pauses.
 */
export class Road extends Drawing {
  override isSmooth = true;
  /** The second of the ride at which the rider is. */
  private second: number | null = null;
  private pedals = 0;
  private wheels = 0;
  /** Seconds that the rider waits before he starts again on the left. */
  private waiting = 0;
  private readonly backdrop = new Backdrop();

  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    // The signs stay on the handles while a pause is dragged.
    addPainter(this);
    canvas.addEventListener('pointermove', event => setHover(this.toSecond(event.offsetX)));
    canvas.addEventListener('pointerleave', () => setHover(null));
  }

  protected heightFor(width: number) {
    return width < 560 ? 104 : 146;
  }

  private get scale() {
    return this.height / 172;
  }

  private get ground() {
    return this.height - 1;
  }

  private toX(second: number) {
    return ((second - view.from) / (view.to - view.from)) * this.width;
  }

  private toSecond(x: number) {
    return view.from + (x / this.width) * (view.to - view.from);
  }

  private speedAt(second: number): number {
    const [speeds] = ride.peek()!.speed.levels;
    return speeds[clamp(Math.round(second), 0, speeds.length - 1)];
  }

  private isPausedAt(second: number): boolean {
    return shownPauses.some(({ from, to }) => second >= from && second < to);
  }

  // --- the way of the rider ----------------------------------------------------------------------

  protected override onTick(seconds: number) {
    if (!ride.peek()) return;
    const before = this.second ?? this.toSecond(-50 * this.scale);
    const target = this.findTarget();
    if (target !== null) {
      // The rider follows the pointer quickly, but without jumping.
      this.second = mix(before, target, 1 - Math.exp(-seconds / 0.06));
      this.waiting = 0;
    } else if (this.waiting > 0) {
      this.waiting -= seconds;
      if (this.waiting <= 0) this.second = this.toSecond(-90 * this.scale);
      return;
    } else {
      this.second = this.rideOn(before, seconds);
    }
    this.turnWheels(before, this.second);
  }

  private rideOn(second: number, seconds: number): number {
    const pace = (view.to - view.from) / CROSSING;
    const next = second + pace * seconds * (this.isAtCafe(second) ? 1.5 : 1);
    const x = this.toX(next);
    if (x > this.width + 70 * this.scale) this.waiting = 1.6;
    return x < -110 ? this.toSecond(-100 * this.scale) : next;
  }

  private turnWheels(before: number, second: number) {
    if (this.speedAt(second) <= 0.4) return;
    const angle = (this.toX(second) - this.toX(before)) / (WHEEL_RADIUS * this.scale);
    this.wheels += angle;
    this.pedals += angle * 0.62;
  }

  /** The place of the pointer on the timeline, or the end of a pause that is being dragged. */
  private findTarget(): number | null {
    const edge = held.peek();
    if (dragging.peek() && edge) {
      const pause = pauses.peek().find(({ id }) => id === edge.id);
      if (pause) return pause[edge.edge] - ride.peek()!.t0;
    }
    return hover.second;
  }

  // --- the café stands where the rider has stopped -----------------------------------------------

  /** The longest break, if there is enough space for a table. */
  private findBreak(): Range | null {
    const {
      ride: { found, recorded },
      t0,
    } = ride.peek()!;
    const breaks = found.map(({ pause, movement }): Range => ({
      from: recorded[pause].start - t0,
      to: movement.start - t0,
    }));
    const [longest] = breaks.sort((a, b) => b.to - b.from - (a.to - a.from));
    const hasSpace = longest && this.toX(longest.to) - this.toX(longest.from) > 150 * this.scale;
    return hasSpace ? longest : null;
  }

  private isAtCafe(second: number): boolean {
    const range = this.findBreak();
    return range !== null && second > range.from && second < range.to;
  }

  // --- drawing -----------------------------------------------------------------------------------

  protected draw(pen: Pen, time: number) {
    if (!ride.peek()) return;
    const { ground, scale } = this;
    const second = this.waiting > 0 ? null : this.second;
    this.backdrop.drawOn(pen, `${version} ${pen.variant}`, ownPen => this.drawBackground(ownPen));

    const range = this.findBreak();
    const isResting = second !== null && this.isAtCafe(second);
    if (range) {
      const centre = (this.toX(range.from) + this.toX(range.to)) / 2;
      pen.at(centre + 14 * scale, ground, () => this.drawCafe(pen, time, isResting), { scale });
      if (isResting && this.isPausedAt(second)) {
        pen.begin('pair');
        pen.at(centre + 84 * scale, ground, () => sleepingPair(pen, time), { scale });
      }
    }
    if (second === null || !this.isPausedAt(second)) this.drawWaitingPair(pen, second, time);
    if (second !== null && !isResting) this.drawRider(pen, second, time);
  }

  private drawCafe(pen: Pen, time: number, isResting: boolean) {
    pen.begin('café');
    shadow(pen, 0, 1, 60);
    cafe(pen, time);
    if (!isResting) return;
    pen.begin('resting');
    pen.at(-36, 0, () => restingCyclist(pen, time));
  }

  /** The pair waits at the next sign. After a pause, it stays behind and waves. */
  private drawWaitingPair(pen: Pen, riderSecond: number | null, time: number) {
    const { ground, scale } = this;
    const second = riderSecond ?? -Infinity;
    const shown = this.pausesInView();
    const next = shown.find(({ from }) => from > second);
    const last = shown.findLast(({ to }) => to <= second);
    pen.begin('pair');
    if (last && (!next || second - last.to < (next.from - last.to) * 0.6)) {
      const wave = Math.sin(time * 9) * 5;
      const hand: Point = [11 + wave * 0.5, -17 + Math.abs(wave) * 0.3];
      const left = { mood: 'happy', leftArm: [-9, 7] } as const;
      const right = { mood: 'happy', rightArm: hand } as const;
      const x = this.toX(last.to) + 92 * scale;
      pen.at(x, ground, () => pausePair(pen, left, right, 22), { scale });
    } else if (next) {
      const x = this.toX(next.from) - 84 * scale;
      pen.at(x, ground, () => sleepingPair(pen, time), { scale });
    }
  }

  private drawRider(pen: Pen, second: number, time: number) {
    const { ground, scale, pedals, wheels } = this;
    const x = this.toX(second);
    const speed = this.speedAt(second);
    const isPaused = this.isPausedAt(second);
    pen.at(
      x - 40 * scale,
      ground,
      () => {
        pen.begin('rider');
        if (isPaused) pairOnRack(pen, time);
        pen.begin('rider');
        const mood = isPaused ? 'awake' : 'happy';
        cyclist(pen, { pedals, wheels, time, wind: Math.min(1, speed / 6), mood });
      },
      { scale },
    );
    if (speed > 0.4 && x > 0) this.drawLabel(pen, x, speed, isPaused);
  }

  /** What the bike computer shows, and whether it counts. */
  private drawLabel(pen: Pen, x: number, speed: number, isPaused: boolean) {
    const { width, height, ground, scale } = this;
    const isNearEdge = x > width - 150 * scale;
    const left = isNearEdge ? x - 62 * scale : x + 62 * scale;
    const top = ground - 130 * scale;
    const size = height < 120 ? 6.6 : 8.2;
    const align = isNearEdge ? 'right' : 'left';
    pen.begin('label');
    pen.write(`${formatSpeed(speed)} ${speedUnit()}`, left, top, { size, align, width: 1.9 });
    if (isPaused) pen.write('not counted', left, top + size * 2.3, { size: size * 0.92, align });
  }

  // --- the background ----------------------------------------------------------------------------

  private drawBackground(pen: Pen) {
    const { ground, scale } = this;
    this.drawHills(pen);
    this.drawTrees(pen);
    for (const { from, to, id } of this.pausesInView()) {
      pen.begin(`start ${id}`);
      pen.at(this.toX(from), ground, () => townSign(pen, { side: -0.9 }), { scale });
      pen.begin(`end ${id}`);
      pen.at(this.toX(to), ground, () => townSign(pen, { isExit: true, side: 0.9 }), { scale });
    }
  }

  /** The signs need some space, so only the selected pause is shown if it is short. */
  private pausesInView(): ShownPause[] {
    const shown = shownPauses.filter(({ id, from, to }) => {
      const [left, right] = [this.toX(from), this.toX(to)];
      const isInView = right > -60 && left < this.width + 60;
      const isWide = right - left > 130 * this.scale;
      return isInView && (isWide || id === selected.peek());
    });
    return shown.slice(0, 4);
  }

  /** The hills move more slowly than the timeline, because they are further away. */
  private drawHills(pen: Pen) {
    const { width, ground, scale } = this;
    const { context, colours } = pen;
    const shift = (view.from / (view.to - view.from)) * width * 0.25;
    pen.begin('hills');
    for (const { level, height, opacity } of [
      { level: 1, height: 52, opacity: 0.45 },
      { level: 2, height: 30, opacity: 0.75 },
    ]) {
      const ridge: Point[] = [];
      for (let x = -20; x <= width + 30; x += 26) {
        const place = (x + shift * level) / (210 / level);
        const bump = noise(90 + level, place) * 17 + noise(95 + level, place * 2.7) * 5;
        ridge.push([x, ground - scale * (height + bump)]);
      }
      context.globalAlpha = opacity;
      pen.cover([...ridge, [width + 30, ground], [-20, ground]], colours.grey);
      context.globalAlpha = opacity + 0.05;
      pen.curve(ridge, { width: 1.2, wobble: 0.6 });
      context.globalAlpha = 1;
    }
  }

  /** The trees stand at fixed times, so they move with the timeline. */
  private drawTrees(pen: Pen) {
    const { width, ground, scale } = this;
    const secondsPerPixel = (view.to - view.from) / width;
    const spacing = 2 ** Math.ceil(Math.log2(secondsPerPixel * 150 * scale));
    const first = Math.floor(view.from / spacing) - 1;
    const last = Math.ceil(view.to / spacing) + 1;
    for (let i = first; i <= last; i++) {
      const chance = noise(17, i * 1.37);
      if (chance > 0.35) continue;
      const x = this.toX((i + noise(18, i * 2.11) * 0.3) * spacing);
      if (x < -40 || x > width + 40) continue;
      pen.begin(`tree ${i}`);
      const size = 0.62 + (chance + 1) * 0.22;
      pen.at(x, ground, () => drawTree(pen), { scale: scale * size });
    }
  }
}

function drawTree(pen: Pen) {
  const crown = shape('-14,-24 -19,-44 -9,-66 3,-74 14,-62 18,-42 11,-25');
  pen.line(0, 0, 0.6, -36, { width: 2.2 });
  pen.context.globalAlpha = 0.9;
  pen.cover(crown);
  pen.context.globalAlpha = 1;
  pen.paper(crown, pen.colours.blue, { cut: 13, shift: [2.4, 1.6] });
  pen.loop(crown, { width: 1.7 });
  pen.line(0.4, -20, 0.8, -56, { width: 1.5 });
  pen.line(0.6, -38, 7, -47, { width: 1.2 });
  pen.line(0.6, -32, -7, -41, { width: 1.2 });
}
