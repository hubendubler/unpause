import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { circle, roundedBox, shape } from '../drawing/shapes';
import { eyes } from './face';

const LENGTH = 176;

/** An open-top bus that drives to the right. Its rear end is at the origin. */
export function bus(pen: Pen, text: string, wheelAngle: number, drawPassengers: () => void) {
  const { yellow } = pen.colours;
  drawPassengers();
  pen.begin('bus body');
  const body = roundedBox(0, -66, LENGTH, 54, 11);
  pen.cover(body);
  pen.paper(body, yellow, { cut: 22, shift: [2, 1.6] });
  pen.loop(body, { width: 2.6 });
  for (const x of [12, 47, 82]) {
    const pane = roundedBox(x, -57, 28, 20, 5);
    pen.cover(pane);
    pen.loop(pane, { width: 1.8 });
    pen.line(x + 8, -41, x + 15, -53, { width: 1 });
  }
  driver(pen);
  const lettering = { size: 6.4, align: 'center', width: 1.7, colour: INK_ON_YELLOW } as const;
  pen.write(text, 88, -20, lettering);
  const headlight = [170, -22, 3] as const;
  pen.circle(...headlight, { width: 1.6 });
  for (const x of [36, 140]) wheel(pen, x, wheelAngle);
}

function driver(pen: Pen) {
  const pane = roundedBox(122, -57, 44, 24, 6);
  pen.cover(pane);
  pen.cover(circle(143, -44, 7.5));
  pen.circle(143, -44, 7.4, { width: 1.8 });
  eyes(pen, [145, -45], [149, -45], 'awake', 1.2);
  const cap = shape('136,-48 140,-53.4 148,-52 154,-48.6');
  pen.curve(cap, { width: 3, wobble: 0.2 });
  pen.loop(pane, { width: 1.8 });
}

function wheel(pen: Pen, x: number, angle: number) {
  pen.cover(circle(x, -13, 14), pen.colours.ink);
  pen.cover(circle(x, -13, 7));
  pen.line(x, -13, x + 6 * Math.cos(angle), -13 + 6 * Math.sin(angle), { width: 1.4 });
  pen.dot(x, -13, 1.8);
}
