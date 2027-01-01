import { mix } from '../../src/ui/motion';
import type { Pen } from '../drawing/pen';
import { between, move, type Point, shape } from '../drawing/shapes';
import { head } from './cyclist';
import { joint, limb } from './limbs';

/** A table outside of a café. The coffee is hot if `time` is given. */
export function cafe(pen: Pen, time?: number) {
  pen.line(0, -34, 0, -92, { width: 2.4, wobble: 0.6 });
  const parasol = shape(
    '-44,-88 -30,-104 0,-114 30,-104 44,-88 30,-90 15,-86.5 0,-90 -15,-86.5 -30,-90',
  );
  pen.cover(parasol);
  pen.paper(parasol, pen.colours.yellow, { cut: 12, shift: [2, -1.4] });
  pen.loop(parasol, { width: 2.3 });
  for (const fold of ['0,-114 -7,-102 -15,-87', '0,-114 7,-102 15,-87']) {
    pen.curve(shape(fold), { width: 1.4 });
  }

  const tabletop = shape('-25,-36 0,-37.4 25,-36');
  pen.curve(tabletop, { width: 3.6, wobble: 0.4 });
  pen.line(0, -36, 0, -2, { width: 2.4 });
  pen.curve(shape('-12,0 0,-4 12,0'), { width: 2.2 });
  cup(pen, 13, -40, { time });
}

export function cup(
  pen: Pen,
  x: number,
  y: number,
  { time, scale = 1 }: { time?: number; scale?: number } = {},
) {
  pen.at(
    x,
    y,
    () => {
      pen.arc(7, -6, 3.6, 3, -1.4, 1.5, { width: 1.7, wobble: 0.2 });
      const bowl = shape('-7,-10 7,-10 5.6,-1.6 3,0 -3,0 -5.6,-1.6');
      pen.cover(bowl);
      pen.loop(bowl, { width: 1.9, wobble: 0.4 });
      const saucer = shape('-9,1.6 0,2.4 9,1.4');
      pen.curve(saucer, { width: 1.6, wobble: 0.2 });
      if (time !== undefined) steam(pen, 0, -13, time, 0.8);
    },
    { scale },
  );
}

export function steam(pen: Pen, x: number, y: number, time: number, size = 1) {
  for (const i of [0, 1]) {
    const wave = (k: number) => Math.sin(time * 3 + k * 1.5 + i * 2) * 2.2 * size;
    const left = x + (i * 6 - 3) * size;
    const puff: Point[] = [
      [left + wave(0) * 0.3, y],
      [left + wave(1), y - 5 * size],
      [left + wave(2), y - 10 * size],
      [left + wave(3) * 1.4, y - 15 * size],
    ];
    pen.curve(puff, { width: 1.3, wobble: 0.3 });
  }
}

/** The cyclist sits on a chair and drinks a coffee. The table is on the right. */
export function restingCyclist(pen: Pen, time: number) {
  const { ink, yellow } = pen.colours;
  pen.lines(shape('-19,-58 -16,-28 7,-28'), { width: 2.4 });
  pen.lines(shape('-15,-28 -18,0'), { width: 2.2 });
  pen.lines(shape('6,-28 9,0'), { width: 2.2 });

  limb(pen, shape('-4,-34 14,-36 17,-20 18,-6'), { from: 12, to: 7 });
  const shorts = shape('-6,-34 2,-35.4 8,-36');
  limb(pen, shorts, { from: 14, to: 12.5, fill: ink });
  const shoe = move(shape('-7,-5 2,-6 10,-2 9,1 -7,1'), [20, -1]);
  pen.cover(shoe);
  pen.loop(shoe, { width: 2 });

  const jersey = shape('-15,-34 -17,-54 -9,-70 3,-71 8,-58 6,-40 2,-31');
  pen.cover(jersey);
  pen.paper(jersey, yellow, { shift: [1.8, 1.4] });
  pen.loop(jersey, { width: 2.3 });

  const sip = Math.max(0, Math.sin(time * 0.9)) ** 3;
  const shoulder: Point = [-3, -62];
  const hand: Point = [mix(26, 17, sip), mix(-46, -72, sip)];
  const elbow = joint(shoulder, hand, 18, 17, -1);
  limb(pen, [shoulder, elbow, hand], { from: 9, to: 6 });
  limb(pen, [shoulder, between(shoulder, elbow, 0.7)], { from: 11, to: 9, fill: yellow });
  head(pen, [1, -88], sip > 0.5 ? 'happy' : 'awake');
  cup(pen, hand[0] + 4, hand[1] + 2, { scale: 0.7 });
}
