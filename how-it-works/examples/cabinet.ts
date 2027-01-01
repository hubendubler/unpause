import { whole } from '../../src/ui/format';
import { Drawing } from '../drawing/drawing';
import type { Pen } from '../drawing/pen';
import { move, type Point, rectangle, shape } from '../drawing/shapes';
import { person } from '../figures/person';
import { shadow } from '../figures/scenery';

const FIELDS = ['time', 'distance', 'speed', 'power', 'altitude'];
const SAMPLES = 360_000;
/**
 * Seconds in the drawing for adding up one field. With objects it takes five times as long, like in
 * the measurement.
 */
const WITH_ARRAYS = 1.7;
const WITH_OBJECTS = 5 * WITH_ARRAYS;
/** After this many seconds, both begin again. */
const ROUND = 10.5;

/** The size of a box for one sample. */
const BOX = 34;
const ROWS = 4;

/**
 * Two ways to store a ride: a cabinet with one drawer per field, and a shelf with one box per
 * sample. Both people add up the speeds.
 */
export class Cabinet extends Drawing {
  protected heightFor(width: number) {
    return width < 640 ? 488 : 246;
  }

  protected draw(pen: Pen, time: number) {
    const { width } = this;
    const seconds = time % ROUND;
    const columns = width < 760 ? 6 : 7;
    if (width < 640) {
      pen.at(12, 232, () => drawCabinet(pen, seconds));
      pen.at(12, 480, () => drawShelf(pen, seconds, columns));
    } else {
      const left = Math.min(width / 2 + 34, width - columns * BOX - 112);
      pen.at(22, 238, () => drawCabinet(pen, seconds));
      pen.at(left, 238, () => drawShelf(pen, seconds, columns));
    }
  }
}

const TITLE = { size: 8.4, width: 2 };
const FIGURE = { scale: 1.12 };

/** How many speeds somebody has added up. */
function writeCount(pen: Pen, x: number, share: number) {
  const samples = Math.round((SAMPLES * Math.min(1, share)) / 1000) * 1000;
  pen.write(`${whole(samples)} speeds`, x, -112, { size: 7, width: 1.9 });
}

// --- one drawer per field --------------------------------------------------------------------------

const DRAWER_WIDTH = 150;
const DRAWER_HEIGHT = 30;

function drawCabinet(pen: Pen, seconds: number) {
  const share = seconds / WITH_ARRAYS;
  const top = -10 - FIELDS.length * DRAWER_HEIGHT;
  pen.begin('drawers');
  pen.write('one array per field', 0, -208, TITLE);
  pen.line(-8, 0, 322, 0, { width: 2.2 });
  const cabinet = rectangle(0, top - 4, DRAWER_WIDTH, -8);
  pen.paperPolygon(cabinet, pen.colours.blue, [4, 3]);
  pen.coverPolygon(cabinet);
  pen.polygon(cabinet, { width: 2.6 });
  for (const x of [8, DRAWER_WIDTH - 8]) pen.line(x, -8, x, 0, { width: 3.4 });
  FIELDS.forEach((name, i) => {
    if (name !== 'speed') pen.at(0, top + i * DRAWER_HEIGHT, () => drawClosedDrawer(pen, name));
  });
  const openDrawer = top + FIELDS.indexOf('speed') * DRAWER_HEIGHT;
  pen.at(0, openDrawer, () => drawOpenDrawer(pen, share));

  pen.begin('fast');
  pen.at(186, 0, () => drawFastPerson(pen, seconds, share >= 1), FIGURE);
  writeCount(pen, 210, share);
}

const HANDLE = shape('114,13 123,18 132,13');

function drawClosedDrawer(pen: Pen, name: string) {
  pen.box(6, 2, DRAWER_WIDTH - 12, DRAWER_HEIGHT - 5, 3, { width: 1.7 });
  pen.write(name, 15, 19, { size: 7 });
  pen.curve(HANDLE, { width: 2.2 });
}

/** The cards that are done are yellow. */
function drawOpenDrawer(pen: Pen, share: number) {
  const { grey, page, yellow } = pen.colours;
  const count = 17;
  const current = Math.min(1, share) * count;
  pen.begin('speed');
  for (let i = 0; i < count; i++) {
    const x = 24 + i * 6.2;
    const isTouched = share < 1 && Math.abs(i - current) < 1.2;
    const top = isTouched ? -18 : -9;
    const card: Point[] = [
      [x, top],
      [x + 15, top - 2],
      [x + 15, 8],
      [x, 8],
    ];
    pen.coverPolygon(card, i < current ? yellow : page);
    pen.polygon(card, { width: 1.3 });
  }
  const front = shape('-5,5 155,5 152,34 -2,34');
  pen.paperPolygon(front, grey, [2, 3]);
  pen.coverPolygon(front);
  pen.polygon(front, { width: 2.3 });
  pen.write('speed', 15, 25, { size: 7.4, width: 2 });
  pen.curve(move(HANDLE, [0, 5]), { width: 2.4 });
}

function drawFastPerson(pen: Pen, seconds: number, isDone: boolean) {
  const look = { hat: 'cap', colour: pen.colours.yellow } as const;
  shadow(pen, 0, 2, 36);
  if (isDone) {
    const rightHand: Point = [14, -20 + Math.sin(seconds * 8) * 3];
    person(pen, { ...look, mood: 'happy', rightHand });
    return;
  }
  const rightHand: Point = [21 + Math.sin(seconds * 34) * 3, -14];
  pen.at(0, 0, () => person(pen, { ...look, rightHand, leftHand: [17, -8] }), { flip: true });
}

// --- one box per sample ----------------------------------------------------------------------------

function drawShelf(pen: Pen, seconds: number, columns: number) {
  const share = seconds / WITH_OBJECTS;
  const width = columns * BOX;
  const count = columns * ROWS;
  /** The box that is open. */
  const current = Math.floor(Math.min(count, share * count));
  pen.begin('boxes');
  pen.write('one object per second', 0, -208, TITLE);
  pen.line(-8, 0, width + 96, 0, { width: 2.2 });
  for (let row = 0; row < ROWS; row++) {
    const y = -16 - (ROWS - 1 - row) * (BOX + 9);
    pen.line(-4, y, width + 2, y, { width: 2.6 });
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      const draw = () => drawBox(pen, { isDone: i < current, isOpen: i === current });
      pen.at(column * BOX, y, draw);
    }
  }
  const top = -12 - ROWS * (BOX + 9);
  for (const x of [-4, width + 2]) pen.line(x, 0, x, top, { width: 3 });

  pen.begin('slow');
  pen.at(width + 38, 0, () => drawSlowPerson(pen, seconds, share >= 1), FIGURE);
  writeCount(pen, width + 14, share);
}

/** If a box is open, everything else comes out of it as well. */
function drawBox(pen: Pen, { isDone, isOpen }: { isDone: boolean; isOpen: boolean }) {
  const { grey, yellow } = pen.colours;
  const box = rectangle(3, -24, BOX - 4, -1);
  pen.coverPolygon(box);
  pen.paperPolygon(box, isDone ? yellow : grey, [1, 1]);
  pen.polygon(box, { width: 1.6 });
  if (!isOpen) {
    pen.line(11, -17, BOX - 12, -17, { width: 1.4 });
    return;
  }
  pen.line(3, -24, -3, -35, { width: 2 });
  for (const [x, y] of shape('8,-31 15,-36 22,-30')) pen.dot(x, y, 2.4);
}

function drawSlowPerson(pen: Pen, seconds: number, isDone: boolean) {
  shadow(pen, 0, 2, 36);
  const figure = () => {
    if (isDone) {
      person(pen, { hasMoustache: true, mood: 'asleep', rightHand: [9, 18], leftHand: [-9, 18] });
      return;
    }
    const rightHand: Point = [20, -15 + Math.sin(seconds * 9) * 7];
    const leftHand: Point = [17, -6 + Math.cos(seconds * 9) * 6];
    person(pen, { hasMoustache: true, rightHand, leftHand });
  };
  pen.at(0, 0, figure, { flip: true });
  if (isDone) return;
  for (const drop of ['13,-78 15.4,-74 12.4,-73 13,-78', '19,-70 21.4,-66 18.4,-65 19,-70']) {
    pen.curve(shape(drop), { width: 1.4 });
  }
}
