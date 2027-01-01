import { clamp, easeInOut } from '../../src/ui/motion';
import { animate } from '../../src/ui/render-loop';
import { Drawing } from '../drawing/drawing';
import { INK_ON_YELLOW, SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { circle, type Point, rectangle } from '../drawing/shapes';
import { bus } from '../figures/bus';
import { pausePair, snoring } from '../figures/pause-pair';
import { brush, person } from '../figures/person';
import { shadow } from '../figures/scenery';
import { drawMap, drawOverview, drawTimeline, type PageState } from './loop-pictures';

/** Seconds from the first request to the frame. In reality, it is at most 0.017. */
const WAIT = 3.4;
/** Seconds in which the bus arrives, in which the painters get on, and in which it leaves. */
const ARRIVAL = 1.1;
const BOARDING = 0.7;
const TRIP = 2.2;
/** When the pictures are painted, as a share of the trip. */
const PAINTING = 0.55;

export type PartName = 'timeline' | 'overview' | 'map';
const PART_NAMES: PartName[] = ['timeline', 'overview', 'map'];

/** A part of the page that has to be painted. Times are in seconds. */
interface Part {
  name: PartName;
  isOutdated: boolean;
  /** When it went to the bus stop, and when it was asked last. */
  outdatedSince: number;
  askedAt: number;
  /** What its picture shows, and when it was painted. */
  painted: PageState;
  paintedAt: number;
}

const NEVER = -9;

/** The render loop as a bus line. The frame is the bus, and the parts of the page go by it. */
export class LoopDrawing extends Drawing {
  /** What the pictures should show. */
  readonly state: PageState = { pause: 0.34, map: 0 };
  onChange = () => {};
  onFrame = (_parts: number) => {};
  onPaint = (_parts: number) => {};
  private readonly parts = PART_NAMES.map((name): Part => ({
    name,
    isOutdated: false,
    outdatedSince: 0,
    askedAt: NEVER,
    painted: { ...this.state },
    paintedAt: NEVER,
  }));
  /** The bus arrives at this time. Null if nobody has asked for a frame. */
  private frameAt: number | null = null;
  private trip: { start: number; passengers: Part[]; hasPainted: boolean } | null = null;
  private now = 0;
  private isRunning = false;

  get outdated(): PartName[] {
    return this.parts.filter(({ isOutdated }) => isOutdated).map(({ name }) => name);
  }

  get isFrameRequested() {
    return this.frameAt !== null;
  }

  get secondsToFrame() {
    return this.frameAt === null ? null : Math.max(0, this.frameAt - this.now);
  }

  /** Does the same as the function in the app. */
  invalidate(name: PartName) {
    const part = this.parts.find(item => item.name === name)!;
    part.askedAt = this.now;
    if (!part.isOutdated) {
      part.isOutdated = true;
      part.outdatedSince = this.now;
    }
    if (this.frameAt === null) {
      const busIsBack = this.trip ? this.trip.start + BOARDING + TRIP + 0.9 : 0;
      this.frameAt = Math.max(this.now + WAIT, busIsBack + ARRIVAL);
    }
    this.run();
  }

  /** Lets the time pass until everything is painted. */
  private run() {
    if (this.isRunning) return;
    this.isRunning = true;
    let last: number | null = null;
    animate(milliseconds => {
      this.now += last === null ? 0 : Math.min(0.1, (milliseconds - last) / 1000);
      last = milliseconds;
      this.update();
      this.repaint();
      const isNew = this.parts.some(({ paintedAt }) => this.now - paintedAt < 1);
      this.isRunning = this.frameAt !== null || this.trip !== null || isNew;
      return this.isRunning;
    });
  }

  private update() {
    if (this.frameAt !== null && this.now >= this.frameAt) {
      const passengers = this.parts.filter(({ isOutdated }) => isOutdated);
      for (const part of passengers) part.isOutdated = false;
      this.trip = { start: this.now, passengers, hasPainted: false };
      this.frameAt = null;
      this.onFrame(passengers.length);
    }
    const { trip } = this;
    if (trip && !trip.hasPainted && this.now > trip.start + BOARDING + TRIP * PAINTING) {
      trip.hasPainted = true;
      for (const part of trip.passengers) {
        part.painted = { ...this.state };
        part.paintedAt = this.now;
      }
      this.onPaint(trip.passengers.length);
    }
    if (trip && this.now > trip.start + BOARDING + TRIP) this.trip = null;
    this.onChange();
  }

  // --- drawing -----------------------------------------------------------------------------------

  private get isNarrow() {
    return this.width < 640;
  }

  protected heightFor(width: number) {
    return width < 640 ? 356 : 300;
  }

  private get ground() {
    return this.height - 24;
  }

  protected draw(pen: Pen, time: number) {
    const { width, ground, isNarrow } = this;
    pen.begin('road');
    pen.line(2, ground, width - 2, ground, { width: 2.2 });
    for (let x = 30; x < width - 20; x += 64) {
      pen.line(x, ground + 13, x + 26, ground + 13, { width: 2 });
    }
    this.drawBillboard(pen);
    drawBusStop(pen, isNarrow ? 26 : 40, ground, this.isFrameRequested);
    const isNobodyHere = !this.outdated.length && !this.trip;
    if (isNobodyHere) drawBench(pen, isNarrow ? 74 : 104, ground, time);
    else this.drawWaitingPainters(pen);
    this.drawBus(pen);
  }

  private drawWaitingPainters(pen: Pen) {
    const { ground, now, isNarrow } = this;
    this.parts.forEach((part, i) => {
      if (!part.isOutdated) return;
      const place = isNarrow ? 74 + i * 40 : 104 + i * 52;
      const walk = (now - part.outdatedSince) / (0.7 + i * 0.16);
      const progress = isPaused.peek() ? 1 : clamp(walk, 0, 1);
      const isWalking = progress < 1;
      // Whoever is asked again only jumps.
      const isAskedAgain = part.askedAt > part.outdatedSince + 0.05;
      const jump = Math.sin(clamp((now - part.askedAt) / 0.32, 0, 1) * Math.PI) * 9;
      const x = -30 + (place + 30) * progress;
      pen.begin(part.name);
      if (!isWalking) shadow(pen, place, ground + 3, 30);
      pen.at(x, isAskedAgain ? ground - jump : ground, () => {
        drawPainter(pen, part.name, isWalking ? now * 11 : undefined);
      });
    });
  }

  private drawBus(pen: Pen) {
    const { trip, now, width, ground, isNarrow } = this;
    const scale = isNarrow ? 0.86 : 1.06;
    const stop = isNarrow ? 36 : 62;
    const outside = -200 * scale;
    let x: number;
    if (trip) {
      const progress = clamp((now - trip.start - BOARDING) / TRIP, 0, 1);
      x = stop + (width + 40 - stop) * progress ** 1.5;
    } else if (this.frameAt !== null && now > this.frameAt - ARRIVAL) {
      const progress = clamp((now - this.frameAt + ARRIVAL) / ARRIVAL, 0, 1);
      x = outside + (stop - outside) * (1 - (1 - progress) ** 2.4);
    } else {
      return;
    }
    pen.begin('bus');
    const passengers = () => this.drawPassengers(pen);
    pen.at(x, ground + 5, () => bus(pen, 'next frame', x / 14, passengers), { scale });
  }

  /** The painters in the bus. They paint while it drives past the billboard. */
  private drawPassengers(pen: Pen) {
    const { trip, now } = this;
    if (!trip) return;
    const seconds = now - trip.start - BOARDING;
    const isPainting = seconds > TRIP * 0.3 && seconds < TRIP * PAINTING + 0.5;
    const climb = easeInOut(clamp((now - trip.start) / BOARDING, 0, 1));
    trip.passengers.forEach(({ name }, i) => {
      const swing = isPainting ? Math.sin(now * 22 + i * 2) * 0.5 : 0;
      pen.begin(`passenger ${name}`);
      const drawPassenger = () => {
        const rightHand: Point = [10 + swing * 8, -20];
        const look = { ...lookOf(pen, name), hat: 'beret', mood: 'happy', rightHand } as const;
        person(pen, look);
        brush(pen, [18 + swing * 10, -66], 0.1 + swing, look.colour);
      };
      pen.at(28 + i * 42, -44 * climb, drawPassenger, { scale: 0.8 });
    });
  }

  // --- the billboard with the page ---------------------------------------------------------------

  private drawBillboard(pen: Pen) {
    const { width, ground, isNarrow } = this;
    const [boardWidth, boardHeight] = [356, 148];
    const scale = isNarrow ? (width - 16) / boardWidth : 1;
    const x = isNarrow ? 8 : width - 372;
    const y = isNarrow ? 6 : 8;
    const [timeline, overview, map] = this.parts;
    pen.begin('board');
    pen.at(
      x,
      y,
      () => {
        for (const post of [40, boardWidth - 40]) {
          pen.line(post, boardHeight, post, (ground - y) / scale, { width: 3.4 });
        }
        const board = rectangle(0, 0, boardWidth, boardHeight);
        pen.paperPolygon(board, pen.colours.grey, [4, 4]);
        pen.coverPolygon(board);
        pen.polygon(board, { width: 2.8 });
        pen.at(10, 10, () => this.drawPicture(pen, timeline, 206, 88, drawTimeline));
        pen.at(10, 108, () => this.drawPicture(pen, overview, 206, 30, drawOverview));
        pen.at(228, 10, () => this.drawPicture(pen, map, 118, 128, drawMap));
      },
      { scale },
    );
  }

  /** Outdated pictures are pale. */
  private drawPicture(
    pen: Pen,
    part: Part,
    width: number,
    height: number,
    draw: (pen: Pen, width: number, height: number, state: PageState) => void,
  ) {
    const { context } = pen;
    pen.begin(`picture ${part.name}`);
    context.save();
    const age = this.now - part.paintedAt;
    if (age < 0.5) {
      // The new picture appears from left to right, like with a broad brush.
      context.beginPath();
      context.rect(-4, -4, (width + 8) * clamp(age / 0.4, 0, 1), height + 8);
      context.clip();
    }
    draw(pen, width, height, part.painted);
    context.restore();

    const isOnTheWay = !this.trip?.hasPainted && this.trip?.passengers.includes(part);
    if (part.isOutdated || isOnTheWay) {
      context.globalAlpha = 0.66;
      pen.coverPolygon(rectangle(0, 0, width, height));
      context.globalAlpha = 1;
    }
    pen.box(0, 0, width, height, 4, { width: 1.7 });
  }
}

function lookOf(pen: Pen, name: PartName) {
  const { yellow, grey, blue } = pen.colours;
  const colour = { timeline: yellow, overview: grey, map: blue }[name];
  return { colour, hasMoustache: name === 'timeline' };
}

function drawPainter(pen: Pen, name: PartName, walk?: number) {
  const scale = { timeline: 1, overview: 0.78, map: 0.96 }[name];
  const look = lookOf(pen, name);
  pen.at(
    0,
    0,
    () => {
      person(pen, { ...look, hat: 'beret', walk, rightHand: [13, -6] });
      brush(pen, [20, -50], 0.25, look.colour);
    },
    { scale },
  );
  if (walk === undefined) pen.write(name, 2, -84 * scale, { size: 6.6, align: 'center' });
}

/** The sign of a German bus stop, with a button for the request. Its lamp is on after that. */
function drawBusStop(pen: Pen, x: number, ground: number, isRequested: boolean) {
  pen.begin('stop');
  pen.line(x, ground, x, ground - 108, { width: 3 });
  const signY = ground - 122;
  pen.cover(circle(x, signY, 17), SIGNAL_YELLOW);
  pen.circle(x, signY, 17, { width: 2.4 });
  const lettering = { size: 11, align: 'center', width: 3, colour: INK_ON_YELLOW } as const;
  pen.write('H', x, signY + 8.4, lettering);
  const box = rectangle(x - 9, ground - 74, x + 9, ground - 50);
  pen.coverPolygon(box);
  pen.polygon(box, { width: 1.9 });
  const lampY = ground - 62;
  if (isRequested) pen.dot(x, lampY, 6.4, SIGNAL_YELLOW);
  pen.circle(x, lampY, 6, { width: 1.8 });
  if (!isRequested) return;
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * 2 * Math.PI + 0.3;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    pen.line(x + 14 * cos, lampY + 14 * sin, x + 19 * cos, lampY + 19 * sin, { width: 1.7 });
  }
}

/** While nobody waits for the bus, the pair sleeps on the bench. */
function drawBench(pen: Pen, x: number, ground: number, time: number) {
  const seat: Point[] = [
    [x - 18, ground - 21],
    [x + 24, ground - 22],
    [x + 66, ground - 21],
  ];
  pen.begin('bench');
  pen.curve(seat, { width: 3.4 });
  for (const leg of [x - 10, x + 58]) pen.line(leg, ground - 20, leg, ground, { width: 2.4 });
  const sleepers = () => {
    pausePair(pen, { isSitting: true }, { isSitting: true, lean: -0.08 }, 25);
    snoring(pen, 14, -52, time);
  };
  pen.at(x + 20, ground - 24, sleepers, { scale: 0.9 });
}
