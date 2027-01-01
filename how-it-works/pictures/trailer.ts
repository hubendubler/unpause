import type { Pen } from '../drawing/pen';
import { circle, type Point, rectangle } from '../drawing/shapes';
import { cyclist, wheel } from '../figures/cyclist';
import { bar, snoring } from '../figures/pause-pair';
import { movingGround } from './moving-ground';

const GROUND = 148;

/** A cyclist drags a pause along. */
export function trailer(pen: Pen, time: number) {
  movingGround(pen, GROUND, 262, time * 60);
  const riding = { pedals: time * 5, wheels: time * 7, time, wind: 0.6 };
  pen.begin('rider');
  pen.at(152, GROUND, () => cyclist(pen, riding), { scale: 0.86 });

  const deck = 124 + Math.sin(time * 11) * 0.8;
  const rope: Point[] = [
    [91, deck + 1],
    [116, deck + 9 + Math.sin(time * 9) * 1.5],
    [140, 119],
    [152, 122],
  ];
  pen.begin('cart');
  pen.curve(rope, { width: 2 });
  const sway = (shift: number) => Math.sin(time * 2.3 + shift) * 0.07;
  const pair = () => {
    pen.at(-14, 0, () => bar(pen, { hasCap: true, isSitting: true, lean: sway(0) + 0.08 }));
    pen.at(13, 0, () => bar(pen, { isSitting: true, lean: sway(1) }));
  };
  pen.begin('pair');
  pen.at(52, deck - 1, pair, { scale: 1.06 });
  const board = rectangle(16, deck, 94, deck + 7);
  pen.begin('deck');
  pen.coverPolygon(board, pen.colours.yellow);
  pen.polygon(board, { width: 2.2 });
  for (const x of [30, 80]) {
    pen.cover(circle(x, 139, 9));
    wheel(pen, [x, 139], time * 12, 9);
  }
  snoring(pen, 66, deck - 46, time);
}
