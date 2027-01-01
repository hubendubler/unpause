import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { circle, type Point, roundedBox, shape } from '../drawing/shapes';
import { wheel } from '../figures/cyclist';
import { person } from '../figures/person';
import { movingGround } from './moving-ground';

const GROUND = 170;
const HUB: Point = [164, 140];

/** Somebody pushes a wheel that counts the distance. */
export function measuringWheel(pen: Pen, time: number) {
  movingGround(pen, GROUND, 208, time * 42);
  const figure = () =>
    person(pen, { hat: 'cap', walk: time * 5.4, rightHand: [22, 5], leftHand: [21, 9] });
  pen.begin('person');
  pen.at(62, GROUND, figure, { scale: 1.5 });

  pen.begin('wheel');
  pen.lines([...shape('100,113 118,107'), HUB], { width: 3 }, 0.5);
  const counter = roundedBox(118, 94, 34, 20, 5);
  pen.cover(counter);
  pen.paper(counter, pen.colours.yellow, { cut: 9, shift: [1.2, 0.8] });
  pen.loop(counter, { width: 2 });
  const metres = String(100 + (Math.floor(time * 4) % 900));
  const lettering = { size: 6.8, align: 'center', colour: INK_ON_YELLOW } as const;
  pen.write(metres, 135, 109, lettering);
  pen.cover(circle(...HUB, 29));
  wheel(pen, HUB, time * 1.5, 29);
}
