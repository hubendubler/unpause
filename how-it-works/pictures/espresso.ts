import { mix } from '../../src/ui/motion';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { move, rectangle, roundedBox, shape } from '../drawing/shapes';
import { cup } from '../figures/cafe';
import { person } from '../figures/person';
import { shadow } from '../figures/scenery';

const GROUND = 188;
/** The guest comes again after this many seconds. */
const ROUND = 9;
/** Seconds for the way to the counter. */
const ARRIVAL = 1.6;

/** The coffee is ready before the guest has ordered it. */
export function espresso(pen: Pen, time: number) {
  pen.begin('room');
  pen.line(2, GROUND, 258, GROUND, { width: 2.2 });
  const barista = () =>
    person(pen, {
      isHalf: true,
      hasMoustache: true,
      hasApron: true,
      colour: pen.colours.yellow,
      mood: 'happy',
      rightHand: [21, 9],
      leftHand: [-15, 12],
    });
  pen.at(98, GROUND - 36, barista, { scale: 1.5 });
  drawMachine(pen);
  drawCounter(pen);
  pen.begin('cup');
  cup(pen, 146, 110, { time, scale: 1.3 });
  drawGuest(pen, time);
}

function drawMachine(pen: Pen) {
  const body = roundedBox(14, 62, 56, 54, 7);
  pen.begin('machine');
  pen.cover(body);
  pen.paper(body, pen.colours.grey, { shift: [2, 1.4] });
  pen.loop(body, { width: 2.4 });
  pen.line(12, 77, 72, 77, { width: 1.8 });
  for (const button of [27, 42]) pen.circle(button, 69.4, 3, { width: 1.5 });
  const spout = shape('30,84 30,91 54,91 54,84');
  pen.lines(spout, { width: 2.2 });
  pen.line(54, 88, 66, 88, { width: 3.6 });
  for (const x of [20, 34, 48]) {
    const spareCup = move(shape('0,61 10,61 8.6,54 1.4,54'), [x, 0]);
    pen.coverPolygon(spareCup);
    pen.polygon(spareCup, { width: 1.5 });
  }
}

function drawCounter(pen: Pen) {
  const front = shape('6,119 168,119 164,188 10,188');
  pen.begin('counter');
  pen.coverPolygon(front);
  pen.paperPolygon(front, pen.colours.blue, [2, 0]);
  pen.polygon(front, { width: 2.2 });
  for (const x of [48, 87, 126]) pen.line(x, 126, x, GROUND - 3, { width: 1.3 });
  const top = rectangle(0, 113, 174, 120);
  pen.coverPolygon(top);
  pen.polygon(top, { width: 2.2 });
}

function drawGuest(pen: Pen, time: number) {
  // Without animation, he has already arrived.
  const seconds = isPaused.peek() ? ARRIVAL : time % ROUND;
  const isWalking = seconds < ARRIVAL;
  const x = mix(296, 208, Math.min(1, seconds / ARRIVAL));
  const look = { hat: 'helmet', colour: pen.colours.yellow } as const;
  const figure = () => {
    if (isWalking) person(pen, { ...look, walk: time * 9 });
    else person(pen, { ...look, mood: 'surprised', rightHand: [12, -8] });
  };
  const guest = () => {
    shadow(pen, 0, 2, 36);
    pen.at(0, 0, figure, { flip: true });
  };
  pen.begin('guest');
  pen.at(x, GROUND, guest, { scale: 1.42 });
}
