import { clamp, easeInOut } from '../../src/ui/motion';
import { Drawing } from '../drawing/drawing';
import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { between, distance, type Point, rectangle, shape } from '../drawing/shapes';
import type { EditCounts } from '../engine/count-edits';
import { joint, limb } from '../figures/limbs';
import { person } from '../figures/person';

export type Kind = keyof EditCounts;

interface Message {
  kind: Kind;
  /** The type of a record, or what the message is about. */
  label: string;
}

const PAUSED_RECORD = '65280';

/** The messages around the place where the rider sets off. */
const BELT: Message[] = [
  { kind: 'unchanged', label: '20' },
  { kind: 'unchanged', label: '20' },
  { kind: 'unchanged', label: 'pause' },
  { kind: 'unchanged', label: PAUSED_RECORD },
  { kind: 'unchanged', label: PAUSED_RECORD },
  { kind: 'inserted', label: 'resume' },
  { kind: 'retyped', label: PAUSED_RECORD },
  { kind: 'retyped', label: PAUSED_RECORD },
  { kind: 'retyped', label: PAUSED_RECORD },
  { kind: 'removed', label: 'resume' },
  { kind: 'adjusted', label: '20' },
  { kind: 'adjusted', label: '20' },
  { kind: 'replaced', label: 'totals' },
];

/** After the last message, the first one comes again. */
const wrap = (place: number) => ((place % BELT.length) + BELT.length) % BELT.length;
const messageAt = (place: number) => BELT[wrap(place)];

/** Seconds in which the belt moves, and in which it stands still. */
const MOVE = 0.4;
const WORK = 1;
/** The distance between two sheets on the belt. */
const PITCH = 66;
const SHEET_WIDTH = 50;
const SHEET_HEIGHT = 58;
const PERSON_SCALE = 1.42;

/** All messages of the file pass by a desk, and only a few of them are changed. */
export class DeskDrawing extends Drawing {
  override isSmooth = true;
  onArrive = (_kind: Kind) => {};
  /** Seconds. At the start, a paused record lies on the desk. */
  private now = 6 * (MOVE + WORK) + MOVE + 0.45;
  private lastPlace = -1;

  protected heightFor() {
    return 196;
  }

  private get ground() {
    return this.height - 8;
  }

  private get belt() {
    return this.ground - 32;
  }

  /** The place on the belt that is on the desk. */
  private get place() {
    return Math.floor(this.now / (MOVE + WORK));
  }

  /** How far the belt has moved to this place, and how much of the work is done. From 0 to 1. */
  private get progress() {
    const seconds = this.now - this.place * (MOVE + WORK);
    return {
      move: easeInOut(clamp(seconds / MOVE, 0, 1)),
      work: clamp((seconds - MOVE) / WORK, 0, 1),
    };
  }

  protected override onTick(seconds: number) {
    this.now += seconds;
    if (this.place === this.lastPlace) return;
    this.lastPlace = this.place;
    this.onArrive(messageAt(this.place).kind);
  }

  // --- drawing -----------------------------------------------------------------------------------

  protected draw(pen: Pen) {
    const { width, ground, belt } = this;
    const centre = Math.round(width / 2);
    pen.begin('floor');
    pen.line(2, ground, width - 2, ground, { width: 2 });
    pen.write('original', 6, 14, { size: 8, width: 1.9 });
    pen.write('new file', width - 6, 14, { size: 8, width: 1.9, align: 'right' });
    this.drawPerson(pen, [centre - 44, belt - 4]);
    this.drawBelt(pen);
    this.drawWaitingSheets(pen, centre);
    this.drawFinishedSheets(pen, centre);
    drawBasket(pen, centre + 92, ground);

    const desk: Point = [centre, belt];
    const hand = this.drawWork(pen, desk);
    const shoulder: Point = [centre - 44 + 7 * PERSON_SCALE, belt - 4 - 42 * PERSON_SCALE];
    drawArm(pen, shoulder, hand);
  }

  private drawPerson(pen: Pen, [x, y]: Point) {
    const isIdle = messageAt(this.place).kind === 'unchanged';
    pen.begin('person');
    const look = {
      hat: 'bun',
      hasGlasses: true,
      isHalf: true,
      hasRightArm: false,
      leftHand: [-13, 21],
      lean: isIdle ? 0.02 : 0.07,
      mood: isIdle ? 'awake' : 'happy',
    } as const;
    pen.at(x, y, () => person(pen, look), { scale: PERSON_SCALE });
  }

  private drawBelt(pen: Pen) {
    const { width, belt, ground, place, progress } = this;
    const bottom = belt + 13;
    pen.begin('belt');
    const band = rectangle(-4, belt, width + 4, bottom);
    pen.coverPolygon(band);
    pen.paperPolygon(band, pen.colours.grey, [0, 1]);
    for (const y of [belt, bottom]) pen.line(-4, y, width + 4, y, { width: 2.4 });
    const angle = (place + progress.move) * 2.2;
    const y = belt + 6.5;
    for (let x = 24; x < width; x += 58) {
      const roller: Point[] = [
        [x - 5, y],
        [x, y - 5],
        [x + 5, y],
        [x, y + 5],
      ];
      pen.cover(roller);
      pen.circle(x, y, 4.4, { width: 1.5, wobble: 0.4 });
      pen.line(x, y, x + 4 * Math.cos(angle), y + 4 * Math.sin(angle), { width: 1.2 });
    }
    for (let x = 53; x < width; x += 174) pen.line(x, bottom + 1, x, ground, { width: 2.6 });
  }

  /** Number of sheets that fit on one side of the desk, and some that are out of sight. */
  private get reach() {
    return Math.ceil(this.width / PITCH / 2) + 2;
  }

  /** The sheets on the left. Inserted messages are not among them. */
  private drawWaitingSheets(pen: Pen, centre: number) {
    const { place, belt, progress, reach } = this;
    const isInOriginal = (k: number) => messageAt(k).kind !== 'inserted';
    const arriving = isInOriginal(place) ? 1 - progress.move : 0;
    for (let k = place + reach; k > place; k--) {
      if (!isInOriginal(k)) continue;
      const slot = range(place + 1, k).filter(isInOriginal).length + 1;
      drawSheet(pen, k, [centre - (slot + arriving) * PITCH, belt], { isDone: false });
    }
  }

  /** The sheets on the right. Removed messages are not among them. */
  private drawFinishedSheets(pen: Pen, centre: number) {
    const { place, belt, progress, reach } = this;
    const isInNewFile = (k: number) => messageAt(k).kind !== 'removed';
    const leaving = isInNewFile(place - 1) ? progress.move : 1;
    for (let k = place - reach; k < place; k++) {
      if (!isInNewFile(k)) continue;
      const slot = range(k + 1, place).filter(isInNewFile).length;
      drawSheet(pen, k, [centre + (slot + leaving) * PITCH, belt], { isDone: true });
    }
  }

  // --- the work ----------------------------------------------------------------------------------

  /** Draws the sheet on the desk and what is done with it. Returns where the hand is. */
  private drawWork(pen: Pen, desk: Point): Point {
    const { kind } = messageAt(this.place);
    if (kind === 'inserted') return this.drawInsertion(pen, desk);
    if (kind === 'removed') return this.drawRemoval(pen, desk);
    return this.drawChange(pen, desk, kind);
  }

  private drawInsertion(pen: Pen, [x, y]: Point): Point {
    const { move, work } = this.progress;
    const rest: Point = [x - 58, y - 3];
    const drop = easeInOut(clamp(work / 0.45, 0, 1));
    const sheet: Point = [x - 6 * (1 - drop), y - 66 * (1 - drop)];
    if (move === 1) {
      drawSheet(pen, this.place, sheet, { isDone: true, angle: (1 - drop) * -0.12 });
    }
    if (work < 0.55) return [sheet[0] - 20, sheet[1] - SHEET_HEIGHT + 8];
    return between([x - 20, y - SHEET_HEIGHT + 8], rest, (work - 0.55) / 0.3);
  }

  private drawRemoval(pen: Pen, [x, y]: Point): Point {
    const { move, work } = this.progress;
    const rest: Point = [x - 58, y - 3];
    if (work < 0.42) {
      const lift = easeInOut(clamp((work - 0.1) / 0.3, 0, 1));
      const sheet: Point = [x - (1 - move) * PITCH, y - 30 * lift];
      drawSheet(pen, this.place, sheet, { isDone: false, angle: -0.1 * lift });
      const corner: Point = [sheet[0] - 18, sheet[1] - SHEET_HEIGHT + 8];
      return move < 1 ? rest : between(rest, corner, clamp(work / 0.1, 0, 1));
    }
    // a paper ball on its way to the basket
    const flight = clamp((work - 0.42) / 0.5, 0, 1);
    const top = y - SHEET_HEIGHT;
    const [ballX, ballY] = between([x + 4, top - 22], [x + 92, y + 4], flight);
    const arc = Math.sin(flight * Math.PI) * 34;
    if (flight < 1) drawPaperBall(pen, [ballX, ballY - arc], flight * 7);
    return between([x + 4, top - 14], rest, clamp((work - 0.6) / 0.35, 0, 1));
  }

  private drawChange(pen: Pen, [x, y]: Point, kind: Exclude<Kind, 'inserted' | 'removed'>): Point {
    const { move, work } = this.progress;
    const rest: Point = [x - 58, y - 3];
    const isDone = kind !== 'unchanged' && work >= 0.4;
    // A sheet with new totals is turned round.
    const isTurning = kind === 'replaced' && work > 0.2 && work < 0.6;
    const turn = isTurning ? Math.max(0.08, Math.abs((work - 0.4) / 0.2)) : 1;
    const { context } = pen;
    context.save();
    context.translate(x - (1 - move) * PITCH, 0);
    context.scale(turn, 1);
    drawSheet(pen, this.place, [0, y], { isDone });
    context.restore();
    if (kind === 'unchanged' || move < 1) return rest;

    const top = y - SHEET_HEIGHT;
    const targets: Record<typeof kind, Point> = {
      adjusted: [x - 8, top + 27],
      replaced: [x - 24, top + 20],
      retyped: [x - 10, top + 11],
    };
    const isOnTheWay = work < 0.4;
    const reach = isOnTheWay
      ? easeInOut(work / 0.4)
      : 1 - easeInOut(clamp((work - 0.55) / 0.4, 0, 1));
    const hand = between(rest, targets[kind], reach);
    if (kind === 'retyped' && isOnTheWay && work > 0.04) {
      drawLabel(pen, [hand[0] + 12, hand[1]], '20');
    }
    return hand;
  }
}

/** The numbers from `from` up to, but not including, `to`. */
const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

// --- things ----------------------------------------------------------------------------------------

/** `isDone` is true after the work on the message. */
function drawSheet(
  pen: Pen,
  place: number,
  [x, y]: Point,
  { isDone, angle }: { isDone: boolean; angle?: number },
) {
  const { kind, label } = messageAt(place);
  const isRecord = label === '20' || label === PAUSED_RECORD;
  const isRetyped = isDone && kind === 'retyped';
  const isPaused = label === PAUSED_RECORD && !isRetyped;
  pen.begin(`sheet ${wrap(place)}`);
  pen.at(
    x,
    y - 2,
    () => {
      drawPage(pen, isPaused);
      const hasNewLabel = isRetyped || (isDone && (kind === 'inserted' || kind === 'replaced'));
      const text = isRetyped ? '20' : label;
      if (hasNewLabel) drawLabel(pen, [0, -SHEET_HEIGHT + 11], text);
      else pen.write(text, 0, -SHEET_HEIGHT + 14, { size: 6.2, align: 'center', width: 1.6 });

      if (isRecord || label === 'totals') {
        const isFirstNew = isRetyped || (isDone && kind === 'adjusted');
        const areAllNew = isDone && kind === 'replaced';
        [32, 26, 30].forEach((length, row) => {
          const isNew = areAllNew || (isFirstNew && row === 0);
          drawValue(pen, -31 + row * 11, length, { isNew, isPaused });
        });
      } else {
        drawEvent(pen, label);
      }
    },
    { angle },
  );
}

function drawPage(pen: Pen, isPaused: boolean) {
  const { grey, blue } = pen.colours;
  const half = SHEET_WIDTH / 2;
  const page = rectangle(-half, -SHEET_HEIGHT, half, 0);
  pen.paperPolygon(page, grey, [2.4, 1.4]);
  pen.coverPolygon(page);
  if (isPaused) {
    const pyjamas = rectangle(-half, -SHEET_HEIGHT + 19, half, 0);
    pen.paperPolygon(pyjamas, blue, [0, 0]);
    pen.hatch(pyjamas, { angle: -0.95, gap: 9, stroke: { width: 1.3 }, loose: 0.6 });
  }
  pen.polygon(page, { width: 1.9 });
}

/** A scribbled value. New values are marked. */
function drawValue(
  pen: Pen,
  y: number,
  length: number,
  { isNew, isPaused }: { isNew: boolean; isPaused: boolean },
) {
  const { ink, yellow } = pen.colours;
  const half = SHEET_WIDTH / 2;
  const left = -half + 8;
  if (isPaused) pen.coverPolygon(rectangle(-half + 6, y - 4, half - 6, y + 4));
  if (isNew) {
    pen.paperPolygon(rectangle(-half + 6, y - 4.5, half - 6, y + 4.5), yellow, [0, 0]);
  }
  const scribble: Point[] = [
    [left, y],
    [left + length * 0.3, y - 1.6],
    [left + length * 0.6, y + 1.2],
    [left + length, y - 0.4],
  ];
  pen.curve(scribble, { width: 1.5, colour: isNew ? INK_ON_YELLOW : ink });
}

/** A button like on a bike computer. */
function drawEvent(pen: Pen, label: string) {
  pen.circle(0, -17, 9, { width: 1.6 });
  if (label === 'pause') {
    for (const x of [-3, 3]) pen.line(x, -21.5, x, -12.5, { width: 2.6 });
  } else {
    pen.polygon(shape('-3,-21.5 5,-17 -3,-12.5'), { width: 1.8 });
  }
}

/** A yellow label with a type or a name on it. */
function drawLabel(pen: Pen, [x, y]: Point, text: string) {
  const half = Math.max(13, pen.measure(text, 6.2) / 2 + 5);
  const paper: Point[] = [
    [x - half, y - 7],
    [x + half, y - 7.6],
    [x + half - 1, y + 6],
    [x - half + 0.6, y + 6.6],
  ];
  pen.coverPolygon(paper, pen.colours.yellow);
  pen.polygon(paper, { width: 1.4 });
  pen.write(text, x, y + 3.4, { size: 6.2, align: 'center', width: 1.7, colour: INK_ON_YELLOW });
}

function drawPaperBall(pen: Pen, [x, y]: Point, angle: number) {
  pen.begin('ball');
  pen.at(
    x,
    y,
    () => {
      const ball = shape('-8,-3 -3,-9 4,-7 9,-2 6,6 -1,8 -7,5');
      pen.coverPolygon(ball);
      pen.polygon(ball, { width: 1.7 });
      for (const fold of ['-3,-8 0,0 8,-1', '0,0 -4,5']) pen.lines(shape(fold), { width: 1.2 });
    },
    { angle },
  );
}

function drawBasket(pen: Pen, x: number, ground: number) {
  pen.begin('basket');
  const top = ground - 32;
  const basket: Point[] = [
    [x - 17, top],
    [x + 17, top],
    [x + 12, ground],
    [x - 12, ground],
  ];
  pen.coverPolygon(basket);
  pen.polygon(basket, { width: 2 });
  for (const angle of [1.1, -1.1]) {
    pen.hatch(basket, { angle, gap: 7, stroke: { width: 1.1 }, loose: 1 });
  }
  pen.ellipse(x, top, 18, 3.4, { width: 2 });
}

/** The right arm reaches over the belt. */
function drawArm(pen: Pen, shoulder: Point, hand: Point) {
  const bone = Math.max(15 * PERSON_SCALE, distance(shoulder, hand) * 0.53);
  const elbow = joint(shoulder, hand, bone, bone, hand[1] < shoulder[1] ? 1 : -1);
  pen.begin('hand');
  limb(pen, [shoulder, elbow, hand], { from: 6 * PERSON_SCALE, to: 5 * PERSON_SCALE });
  pen.dot(...hand, 2.8 * PERSON_SCALE);
}
