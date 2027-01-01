import type { Pen } from '../drawing/pen';
import { circle, move, type Point, roundedBox, shape } from '../drawing/shapes';
import { cheek } from '../figures/face';
import { limb } from '../figures/limbs';
import { movingGround } from './moving-ground';

/** A stopwatch on the run. */
export function stopwatch(pen: Pen, time: number) {
  movingGround(pen, 190, 200, time * 90);
  const run = time * 9 + 1.3;
  const hop = Math.abs(Math.sin(run)) * 5;
  const swing = Math.sin(run) * 12;
  // The origin is the middle of the watch.
  pen.at(98, 100 - hop, () => {
    drawLegs(pen, run, 84 + hop);
    pen.begin('arms');
    const leftHand: Point = [-60 - swing, 39];
    limb(
      pen,
      [
        [-46, 2],
        [-66, 16],
        [leftHand[0], 36],
      ],
      { from: 9, to: 7.6 },
    );
    drawHand(pen, leftHand);
    drawWatch(pen, time);
    pen.begin('arm');
    const rightHand: Point = [73 + swing, -12 - swing * 0.4];
    limb(
      pen,
      [
        [46, 4],
        [66, 14],
        [rightHand[0] - 1, rightHand[1] + 4],
      ],
      { from: 9, to: 7.6 },
    );
    drawHand(pen, rightHand);
  });
}

function drawHand(pen: Pen, [x, y]: Point) {
  pen.cover(circle(x, y, 5.4));
  pen.circle(x, y, 5.4, { width: 2 });
}

function drawLegs(pen: Pen, run: number, ground: number) {
  const { grey, ink, page } = pen.colours;
  const legs = [
    { hip: -9, phase: run, fill: grey },
    { hip: 9, phase: run + Math.PI, fill: page },
  ];
  pen.begin('legs');
  for (const { hip, phase, fill } of legs) {
    const lift = Math.max(0, Math.cos(phase)) * 15;
    const foot: Point = [Math.sin(phase) * 30, ground - lift];
    const knee: Point = [(hip + foot[0]) / 2 + 9, (42 + foot[1]) / 2];
    limb(pen, [[hip, 42], knee, foot], { from: 10, to: 8, fill });
    pen.cover(move(shape('-8,-5 3,-7 14,1 12,5 -8,5'), foot), ink);
  }
}

function drawWatch(pen: Pen, time: number) {
  const { yellow } = pen.colours;
  const crown = roundedBox(-9, -67, 18, 13, 4);
  pen.begin('watch');
  pen.cover(crown);
  pen.paper(crown, yellow, { cut: 6, shift: [1, 0.6] });
  pen.loop(crown, { width: 2.2 });
  const sideButton = [31, -43, 41, -53] as const;
  pen.line(...sideButton, { width: 7 });
  pen.cover(circle(0, 0, 51));
  pen.paper(circle(0, 0, 51), yellow, { cut: 17, shift: [2.4, 1.8] });
  pen.circle(0, 0, 51, { width: 2.8 });
  pen.cover(circle(0, 0, 40));
  pen.circle(0, 0, 40, { width: 1.9 });
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const isQuarter = i % 3 === 0;
    const start = isQuarter ? 31 : 35;
    pen.line(start * cos, start * sin, 37 * cos, 37 * sin, { width: isQuarter ? 2 : 1.3 });
  }

  for (const x of [-11, 13]) pen.dot(x, 5, 3.2);
  for (const x of [-18, 20]) cheek(pen, x, 13, 5, 3.4);
  pen.arc(1, 12, 8, 7, 0.3, 2.85, { width: 2.2 });
  const pointer = time * 3 - Math.PI / 2;
  const [cos, sin] = [Math.cos(pointer), Math.sin(pointer)];
  pen.line(-7 * cos, -7 * sin, 30 * cos, 30 * sin, { width: 2.8 });
  pen.dot(0, 0, 3.4);
}
