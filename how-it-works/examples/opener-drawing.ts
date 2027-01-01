import { clamp, easeInOut, easeOut, mix } from '../../src/ui/motion';
import { Backdrop } from '../drawing/backdrop';
import { Drawing } from '../drawing/drawing';
import { noise } from '../drawing/noise';
import { SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { type Point, rectangle } from '../drawing/shapes';
import { cafe, restingCyclist } from '../figures/cafe';
import { cyclist, WHEEL_RADIUS } from '../figures/cyclist';
import type { Mood } from '../figures/face';
import { bar, pairOnRack, snoring } from '../figures/pause-pair';
import { shadow, townSign } from '../figures/scenery';

/** Kilometres of the made-up ride: until the pause, in the original file, and in the forgotten part. */
const UNTIL_PAUSE = 18.54;
const RECORDED = 38.35;
const FORGOTTEN = 3.95;

/** When the parts of the story begin, in seconds. */
const START = { rest: 2, rideOn: 3.7, notice: 6, finish: 6.9, end: 8.1 };
/** The arrow moves for this many seconds after the story. */
const HINT_SECONDS = 4;

export type Status = 'counting' | 'paused' | 'recorded' | 'improving' | 'repaired';

/**
 * A ride with a forgotten pause. At the end, the reader can pull the end of the pause back to the
 * café.
 */
export class OpenerDrawing extends Drawing {
  override isSmooth = true;
  onDistance = (_kilometres: number, _status: Status) => {};
  /** Seconds since the beginning of the story. */
  private storyTime = 0;
  /** How much of the forgotten part has been recovered, from 0 to 1. */
  private recovered = 0;
  private isTried = false;
  private isHeld = false;
  /** Seconds since everything was recovered. */
  private joy = Infinity;
  private distance = 0;
  private readonly backdrop = new Backdrop();

  /** The grip lies on the sign at the end of the pause. */
  constructor(
    canvas: HTMLCanvasElement,
    private readonly grip: HTMLElement,
  ) {
    super(canvas);
    // Without animations, only the end of the story is shown.
    isPaused.subscribe(paused => {
      if (paused) this.storyTime = Math.max(this.storyTime, START.end);
    });
    this.followPointer();
    this.followKeys();
  }

  // --- pulling the sign --------------------------------------------------------------------------

  private followPointer() {
    const { grip } = this;
    let offset = 0;
    grip.addEventListener('pointerdown', event => {
      if (event.button) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      offset = this.pauseEnd - event.clientX;
      this.isHeld = true;
      this.pullTo(this.pauseEnd);
    });
    grip.addEventListener('pointermove', event => {
      if (this.isHeld) this.pullTo(event.clientX + offset);
    });
    const release = () => {
      this.isHeld = false;
      this.repaint();
    };
    grip.addEventListener('pointerup', release);
    grip.addEventListener('pointercancel', release);
  }

  private followKeys() {
    const steps: Record<string, number> = {
      ArrowLeft: -0.05,
      ArrowDown: -0.05,
      ArrowRight: 0.05,
      ArrowUp: 0.05,
    };
    this.grip.addEventListener('keydown', event => {
      const step = steps[event.key];
      if (!step) return;
      event.preventDefault();
      const { leave, notice } = this.places;
      this.pullTo(this.pauseEnd + step * (notice - leave));
    });
  }

  private pullTo(x: number) {
    const { leave, notice } = this.places;
    let recovered = clamp((notice - x) / (notice - leave), 0, 1);
    // The end of the pause snaps to the place where the rider set off.
    if (recovered > 0.96) recovered = 1;
    if (recovered === 1 && this.recovered < 1) this.joy = 0;
    if (recovered > 0) this.isTried = true;
    this.recovered = recovered;
    this.setPlayback({ isMoving: true });
    this.repaint();
  }

  // --- where everything is -----------------------------------------------------------------------

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    if (width < 560) return Math.round(width * 0.5);
    const windowHeight = Math.max(230, innerHeight * 0.62 - 120);
    return Math.round(Math.min(640, windowHeight, 140 + width * 0.3));
  }

  private get scale() {
    return Math.min(this.height / 254, this.width / (this.isNarrow ? 540 : 800));
  }

  private get ground() {
    return this.height - 30 * this.scale;
  }

  private get places() {
    const { width, scale, isNarrow } = this;
    const sign = width * (isNarrow ? 0.14 : 0.18);
    const table = sign + 112 * scale;
    return {
      sign,
      table,
      seat: table - 36 * scale,
      leave: table + 78 * scale,
      notice: width * (isNarrow ? 0.76 : 0.71),
      // On a narrow screen, there is no space for the rider at the end. He rides out of the picture.
      end: isNarrow ? width + 90 * scale : width * 0.89,
    };
  }

  private get pauseEnd() {
    const { leave, notice } = this.places;
    return mix(notice, leave, this.recovered);
  }

  // --- the story ---------------------------------------------------------------------------------

  protected override onTick(seconds: number) {
    this.storyTime += seconds;
    this.joy += seconds;
    // After the story, nothing moves any more until the reader pulls the sign.
    const isOver = this.storyTime > START.end + HINT_SECONDS && this.joy > 1.6;
    if (isOver && !this.isHeld) this.setPlayback({ isMoving: false });
  }

  /** How much of a part of the story is over, from 0 to 1. */
  private progress(from: number, to: number) {
    return clamp((this.storyTime - from) / (to - from), 0, 1);
  }

  private get riderX() {
    const { storyTime, scale } = this;
    const { seat, leave, notice, end } = this.places;
    if (storyTime < START.rest) {
      return mix(-90 * scale, seat, easeOut(this.progress(0, START.rest)));
    }
    if (storyTime < START.notice) {
      return mix(leave, notice, easeInOut(this.progress(START.rideOn, START.notice)));
    }
    return mix(notice, end, easeInOut(this.progress(START.finish, START.end)));
  }

  private reportDistance(x: number) {
    const { storyTime, recovered } = this;
    const { seat, notice, end } = this.places;
    let kilometres = RECORDED;
    let status: Status = 'recorded';
    if (storyTime < START.rest) {
      kilometres = UNTIL_PAUSE * clamp(x / seat, 0, 1);
      status = 'counting';
    } else if (storyTime < START.finish) {
      kilometres = UNTIL_PAUSE;
      status = 'paused';
    } else if (storyTime < START.end) {
      kilometres = mix(UNTIL_PAUSE, RECORDED, (x - notice) / (end - notice));
      status = 'counting';
    }
    if (recovered) status = recovered === 1 ? 'repaired' : 'improving';
    const distance = kilometres + FORGOTTEN * recovered;
    if (distance === this.distance && status !== 'paused') return;
    this.distance = distance;
    this.onDistance(distance, status);
  }

  // --- drawing -----------------------------------------------------------------------------------

  protected draw(pen: Pen, time: number) {
    const { storyTime, scale, pauseEnd, riderX: x } = this;
    const { table } = this.places;
    const isOver = storyTime >= START.end;
    const hasLeft = storyTime >= START.rideOn;
    const isResting = storyTime >= START.rest && !hasLeft;
    // At the end, the lines stand still as well.
    if (isOver) pen.variant = 0;

    this.reportDistance(x);
    this.backdrop.drawOn(pen, '', ownPen => this.drawBackground(ownPen));
    this.drawRoad(pen, x);
    this.drawStartSign(pen, x);
    if (isResting) this.drawBreak(pen, time);
    if (storyTime >= START.notice) this.drawEndSign(pen, time);
    if (!isResting) this.drawRider(pen, x);
    this.placeGrip();

    if (this.recovered) this.drawRecovered(pen, pauseEnd + 50 * scale, x - 78 * scale);
    else if (isOver && !this.isTried) {
      this.drawHint(pen, (table + 44 * scale + pauseEnd - 14 * scale) / 2);
    }
  }

  /** Yellow parts are counted, striped ones are not. */
  private drawRoad(pen: Pen, x: number) {
    const { storyTime } = this;
    const { sign, seat, notice } = this.places;
    this.drawPart(pen, 0, clamp(x, 0, sign), 'counted');
    if (x > sign) {
      let end = this.pauseEnd;
      if (storyTime < START.rideOn) end = Math.min(x, seat);
      else if (storyTime < START.notice) end = x;
      this.drawPart(pen, sign, Math.max(sign + 1, end), 'paused');
    }
    if (storyTime >= START.finish)
      this.drawPart(pen, this.pauseEnd, Math.max(x, notice), 'counted');
  }

  private drawPart(pen: Pen, from: number, to: number, kind: 'counted' | 'paused') {
    if (to - from < 2) return;
    const { ground, scale } = this;
    const part = rectangle(from, ground, to, ground + 17 * scale);
    pen.begin(`road ${kind}`);
    pen.coverPolygon(part, kind === 'counted' ? SIGNAL_YELLOW : pen.colours.blue);
    if (kind === 'paused') {
      pen.hatch(part, { angle: -0.95, gap: 11 * scale + 2, stroke: { width: 2 }, loose: 0.5 });
    }
    pen.polygon(part, { width: 2.4 });
  }

  /** The sign at the beginning of the pause grows out of the ground when the rider arrives. */
  private drawStartSign(pen: Pen, x: number) {
    const { scale, storyTime } = this;
    const { sign } = this.places;
    const isPaused = storyTime >= START.rest;
    const growth = clamp((x - sign + 6 * scale) / (40 * scale), 0, 1);
    if (!growth && !isPaused) return;
    const size = isPaused ? 1 : 0.5 + 0.5 * easeOut(growth);
    pen.begin('sign');
    pen.at(sign, this.ground, () => townSign(pen, { side: -0.9 }), { scale: scale * size });
  }

  private drawBreak(pen: Pen, time: number) {
    const { ground, scale, storyTime } = this;
    const { table, seat } = this.places;
    pen.begin('resting');
    pen.at(seat, ground, () => restingCyclist(pen, storyTime * 1.5), { scale });
    const growth = easeOut(this.progress(START.rest, START.rest + 0.4));
    pen.begin('pair');
    pen.at(
      table + 76 * scale,
      ground,
      () => {
        this.drawPair(pen, 'asleep', time);
        if (growth === 1) snoring(pen, 12, -54, time);
      },
      { scale: scale * growth },
    );
  }

  /** The crossed-out sign at the end of the pause, with the pair in front of it. */
  private drawEndSign(pen: Pen, time: number) {
    const { ground, scale, pauseEnd, isHeld } = this;
    const growth = easeOut(this.progress(START.finish + 0.3, START.finish + 0.75));
    if (!growth) return;
    pen.begin('end');
    const angle = isHeld ? Math.sin(time * 16) * 0.03 - 0.05 : 0;
    pen.at(
      pauseEnd,
      ground,
      () => {
        shadow(pen, 4, 2, 50);
        townSign(pen, { isExit: true, side: 0.9, height: 106 });
      },
      { scale: scale * growth, angle },
    );
    pen.begin('pair');
    const mood = isHeld ? 'surprised' : 'asleep';
    pen.at(pauseEnd + 21 * scale, ground, () => this.drawPair(pen, mood, time), {
      scale: scale * growth,
    });
  }

  private drawPair(pen: Pen, mood: Mood, time: number) {
    const isSurprised = mood === 'surprised';
    const sway = isSurprised ? Math.sin(time * 15) * 0.08 : Math.sin(time * 1.6) * 0.03;
    const leftArm: Point | undefined = isSurprised ? [-9, -9] : undefined;
    const rightArm: Point | undefined = isSurprised ? [9, -9] : undefined;
    const look = { mood, leftArm, rightArm };
    pen.at(-11, 0, () => bar(pen, { ...look, hasCap: true, lean: sway + 0.05 }));
    pen.at(12, 0, () => bar(pen, { ...look, lean: sway - 0.06 }));
  }

  private drawRider(pen: Pen, x: number) {
    const { ground, scale, storyTime, joy } = this;
    const isOver = storyTime >= START.end;
    const isForgetful = storyTime >= START.rideOn && storyTime < START.finish + 0.3;
    const hasNoticed = storyTime >= START.notice && storyTime < START.finish;
    const wheels = x / (WHEEL_RADIUS * scale);
    const hop = joy < 1 ? Math.abs(Math.sin(joy * Math.PI * 2)) * 16 * (1 - joy) : 0;
    pen.begin('rider');
    pen.at(
      x - 40 * scale,
      ground - hop * scale,
      () => {
        if (isForgetful) pairOnRack(pen, storyTime);
        pen.begin('rider');
        cyclist(pen, {
          pedals: wheels * 0.6,
          wheels,
          time: storyTime,
          wind: isOver || hasNoticed ? 0.25 : 1,
          mood: hasNoticed ? 'surprised' : isForgetful ? 'awake' : 'happy',
        });
      },
      { scale },
    );
    if (hasNoticed) {
      const lettering = { size: 20 * scale, align: 'center', width: 4.4 * scale } as const;
      pen.write('!', x + 26 * scale, ground - 172 * scale, lettering);
    }
  }

  /** The recovered kilometres, if there is enough space between the sign and the rider. */
  private drawRecovered(pen: Pen, from: number, to: number) {
    const end = Math.min(to, this.width - 8);
    const size = Math.max(7.4, 12 * this.scale);
    const text = `+${(FORGOTTEN * this.recovered).toFixed(2)} km`;
    if (end - from < pen.measure(text, size)) return;
    pen.begin('recovered');
    const lettering = { size, align: 'center', width: size * 0.25 } as const;
    pen.write(text, (from + end) / 2, this.ground - 26 * this.scale, lettering);
  }

  /** An arrow to the left, with a text above it. */
  private drawHint(pen: Pen, x: number) {
    const { scale, isNarrow, storyTime } = this;
    const size = isNarrow ? 7.4 : Math.max(8.4, 10.5 * scale);
    const rest = clamp(START.end + HINT_SECONDS - storyTime, 0, 1);
    const sway = (Math.cos((storyTime - START.end) * 4.5) - 1) * 4 * scale * rest;
    const reach = isNarrow ? 24 : 46 * scale;
    const level = this.ground - 32 * scale;
    pen.begin('hint');
    const lines = isNarrow ? ['pull it back'] : ['to the café', 'pull the sign back'];
    lines.forEach((line, i) => {
      const y = level - size * (1.6 + 2 * i);
      pen.write(line, x, y, { size, align: 'center', width: size * 0.22 });
    });
    const tip = x - reach + sway;
    const shaft: Point[] = [
      [x + reach + sway, level],
      [x + sway, level + 2.4 * scale],
      [tip, level],
    ];
    pen.curve(shaft, { width: 2.5 });
    const head: Point[] = [
      [tip + 9 * scale, level - 7 * scale],
      [tip, level],
      [tip + 10 * scale, level + 6 * scale],
    ];
    pen.lines(head, { width: 2.5 }, 0.3);
  }

  /** The landscape, the café and the empty road. */
  private drawBackground(pen: Pen) {
    const { width, height, ground, scale } = this;
    pen.begin('hills');
    this.drawHills(pen, { seed: 51, height: 78, shift: 7, opacity: 0.4 });
    this.drawHills(pen, { seed: 52, height: 42, shift: 14, opacity: 0.75 });
    pen.coverPolygon(rectangle(-4, ground, width + 4, height + 4));
    pen.begin('road');
    for (const y of [ground, ground + 17 * scale]) pen.line(-4, y, width + 4, y, { width: 2 });
    pen.begin('café');
    pen.at(
      this.places.table,
      ground,
      () => {
        shadow(pen, 0, 1, 60);
        cafe(pen);
      },
      { scale },
    );
  }

  private drawHills(
    pen: Pen,
    { seed, height, shift, opacity }: Record<'seed' | 'height' | 'shift' | 'opacity', number>,
  ) {
    const { width, ground, scale } = this;
    const ridge: Point[] = [];
    for (let x = -30; x <= width + 60; x += 44 * scale + 8) {
      const bump = noise(seed, x / (300 * scale) + shift) * 26;
      ridge.push([x, ground - scale * (height + bump)]);
    }
    pen.context.globalAlpha = opacity;
    pen.cover([...ridge, [width + 60, ground], [-30, ground]], pen.colours.grey);
    pen.context.globalAlpha = 1;
  }

  private placeGrip() {
    const { grip, scale, pauseEnd, ground } = this;
    grip.hidden = this.storyTime < START.finish + 0.5;
    const width = Math.max(64, 88 * scale);
    const height = Math.max(72, 122 * scale);
    const [x, y] = [pauseEnd - 20 * scale, ground - height + 8];
    Object.assign(grip.style, {
      width: `${width}px`,
      height: `${height}px`,
      transform: `translate(${x}px,${y}px)`,
    });
  }
}
