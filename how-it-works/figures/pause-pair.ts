/** The pause sign as two sleepy figures in striped pyjamas. */

import type { Pen, Stroke } from '../drawing/pen';
import { add, circle, type Point, roundedBox, shape } from '../drawing/shapes';
import { eyes, type Mood } from './face';
import { joint, limb } from './limbs';

export interface Bar {
  mood?: Mood;
  /** Leans to the side, in radians. */
  lean?: number;
  /** From -1 to 1. Moves the feet apart. */
  step?: number;
  hasCap?: boolean;
  /** Where the hands go, seen from the shoulders. */
  leftArm?: Point;
  rightArm?: Point;
  isSitting?: boolean;
}

const WIDTH = 17;
const HEIGHT = 40;
const LEFT = -WIDTH / 2;
const RIGHT = WIDTH / 2;

/** One bar of the sign. The feet are at the origin. */
export function bar(pen: Pen, look: Bar = {}) {
  const { mood = 'asleep', lean = 0, step = 0, isSitting = false, leftArm, rightArm } = look;
  legs(pen, step, isSitting);
  const seat = isSitting ? 0 : -7;
  pen.at(
    0,
    seat,
    () => {
      if (leftArm) arm(pen, [LEFT + 1, -HEIGHT / 2], leftArm);
      body(pen);
      face(pen, mood);
      if (rightArm) arm(pen, [RIGHT - 1, -HEIGHT / 2], rightArm);
      if (look.hasCap) nightcap(pen);
    },
    { angle: lean },
  );
}

function legs(pen: Pen, step: number, isSitting: boolean) {
  const stroke: Stroke = { width: 3, wobble: 0.2, taper: [1, 1] };
  for (const [x, swing] of [
    [-4, step],
    [4, -step],
  ]) {
    if (isSitting) {
      pen.curve(
        [
          [x, -3],
          [x + 9, -4],
          [x + 14, 4],
        ],
        stroke,
      );
      pen.dot(x + 15, 5, 2.7);
    } else {
      pen.curve(
        [
          [x, -10],
          [x + swing * 2, -5],
          [x + swing * 5 + 1, -1.5],
        ],
        stroke,
      );
      pen.dot(x + swing * 5 + 2, -1.4 - Math.max(0, swing) * 2, 2.7);
    }
  }
}

function body(pen: Pen) {
  const outline = roundedBox(LEFT, -HEIGHT, WIDTH, HEIGHT, 8);
  pen.cover(outline);
  const top = -HEIGHT * 0.56;
  const pyjamas: Point[] = [
    [LEFT, top],
    [RIGHT, top],
    [RIGHT, -5],
    [RIGHT - 5, 0],
    [LEFT + 5, 0],
    [LEFT, -5],
  ];
  pen.paperPolygon(pyjamas, pen.colours.blue, [1.6, 1.2]);
  const stripes: Stroke = { width: 2, wobble: 0.3, taper: [2, 2] };
  pen.hatch(pyjamas, { angle: -0.95, gap: 5.6, stroke: stripes, loose: 0.8 });
  pen.curve(
    [
      [LEFT, top],
      [0, top + 1.6],
      [RIGHT, top - 0.4],
    ],
    { width: 1.7 },
  );
  pen.loop(outline, { width: 2.3, wobble: 0.6 });
}

function face(pen: Pen, mood: Mood) {
  const level = -HEIGHT * 0.77;
  eyes(pen, [-3.4, level], [4, level - 0.3], mood, 1.6);
  if (mood === 'asleep' || mood === 'surprised') {
    pen.circle(0.6, level + 5.4, 1.3, { width: 1.3, wobble: 0.1 });
  } else {
    pen.arc(0.4, level + 3.4, 2.8, 2.2, 0.3, 2.8, { width: 1.5, wobble: 0.1 });
  }
}

function arm(pen: Pen, shoulder: Point, reach: Point) {
  const hand = add(shoulder, reach);
  const bone = Math.max(6, Math.hypot(...reach) * 0.56);
  const elbow = joint(shoulder, hand, bone, bone, reach[0] < 0 ? 1 : -1);
  limb(pen, [shoulder, elbow, hand], { from: 4.6, to: 4 });
  pen.dot(...hand, 2.3);
}

function nightcap(pen: Pen) {
  pen.at(LEFT, -HEIGHT, () => {
    const cap = shape('-1.5,5 -1,-4 -8,-8 -13,3 -7,-13 11.5,-9 18.5,4');
    pen.cover(cap);
    pen.paper(cap, pen.colours.yellow, { cut: 9, shift: [0.8, 0.6] });
    pen.curve(cap, { width: 2 });
    pen.curve(shape('-2.5,5.5 8.5,3.6 19.5,4.6'), { width: 3.6, wobble: 0.3 });
    pen.cover(circle(-13, 5.5, 3.2));
    pen.circle(-13, 5.5, 3.2, { width: 1.8, wobble: 0.4 });
  });
}

/** Both bars next to each other. */
export function pausePair(pen: Pen, left: Bar = {}, right: Bar = {}, gap = 24) {
  pen.at(-gap / 2, 0, () => bar(pen, { hasCap: true, ...left }));
  pen.at(gap / 2, 0, () => bar(pen, right));
}

/** The pair leans against each other and sleeps. */
export function sleepingPair(pen: Pen, time: number) {
  pausePair(pen, { lean: 0.07 }, { lean: -0.09 }, 20);
  snoring(pen, 14, -54, time);
}

/** The pair sits on the rack of the bike. Draw the cyclist after it, at the same place. */
export function pairOnRack(pen: Pen, time: number) {
  const sway = (shift: number) => Math.sin(time * 4 + shift) * 0.05;
  pen.lines(shape('-24,-57 20,-60'), { width: 2.6 }, 1);
  pen.line(-18, -56, -1, -28, { width: 1.8 });
  const sitting = (shift: number): Bar => ({ isSitting: true, lean: sway(shift) });
  pen.at(-20.6, -58, () => pausePair(pen, sitting(0), sitting(1), 21), { scale: 0.86 });
}

/** Letters that rise from somebody who sleeps. `time` in seconds. */
export function snoring(pen: Pen, x: number, y: number, time: number) {
  for (let i = 0; i < 3; i++) {
    const age = (time * 0.35 + i / 3) % 1;
    pen.context.globalAlpha = Math.sin(age * Math.PI);
    const drift = age * 17 + Math.sin(age * 7) * 3;
    pen.write('z', x + drift, y - age * 30, { size: 5 + age * 6 });
    pen.context.globalAlpha = 1;
  }
}
