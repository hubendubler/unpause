import type { Pen } from '../drawing/pen';
import { add, ellipse, move, type Point, shape } from '../drawing/shapes';
import { cheek, eyes, type Mood } from './face';
import { joint, limb } from './limbs';

export interface Person {
  colour?: string;
  hat?: keyof typeof hats;
  hasMoustache?: boolean;
  hasGlasses?: boolean;
  hasApron?: boolean;
  mood?: Mood;
  /** Moves the legs, in radians. Without it, the person stands still. */
  walk?: number;
  /** Where the hands are, seen from the shoulders. */
  leftHand?: Point;
  rightHand?: Point;
  /** False if the right arm is drawn separately, for example in front of something. */
  hasRightArm?: boolean;
  /** Only draws the upper half, for somebody behind a counter. */
  isHalf?: boolean;
  /** In radians. */
  lean?: number;
}

const LEFT_SHOULDER: Point = [-7, -42];
const RIGHT_SHOULDER: Point = [7, -42];

/** Looks to the right. The feet are at the origin. */
export function person(pen: Pen, look: Person = {}) {
  const { leftHand = [-9, 19], rightHand = [10, 18], hasRightArm = true, lean = 0 } = look;
  if (!look.isHalf) legs(pen, look.walk);
  pen.at(
    0,
    0,
    () => {
      arm(pen, LEFT_SHOULDER, leftHand, 1);
      body(pen, look);
      head(pen, look);
      if (hasRightArm) {
        arm(pen, RIGHT_SHOULDER, rightHand, rightHand[1] < 0 ? 1 : -1);
        pen.dot(...add(RIGHT_SHOULDER, rightHand), 2.6);
      }
      pen.dot(...add(LEFT_SHOULDER, leftHand), 2.6);
    },
    { angle: lean },
  );
}

function legs(pen: Pen, walk?: number) {
  const isWalking = walk !== undefined;
  const swing = isWalking ? Math.sin(walk) * 7 : 0;
  for (const [hip, step] of [
    [-4, -swing],
    [4, swing],
  ]) {
    const phase = hip > 0 ? 0 : Math.PI;
    const lift = isWalking ? Math.max(0, Math.cos(walk + phase)) * 3 : 0;
    const foot = hip + step;
    limb(
      pen,
      [
        [hip, -22],
        [hip + step * 0.45, -12],
        [foot, -4 - lift],
      ],
      { from: 7, to: 5.6 },
    );
    pen.cover(move(shape('-4,-5 2,-6 9,-1.6 7,0.6 -4,0.6'), [foot, -lift]), pen.colours.ink);
  }
}

function arm(pen: Pen, shoulder: Point, reach: Point, side: 1 | -1) {
  const hand = add(shoulder, reach);
  limb(pen, [shoulder, joint(shoulder, hand, 13, 12, side), hand], { from: 6, to: 5 });
}

function body(pen: Pen, { colour = pen.colours.blue, hasApron }: Person) {
  const shirt = shape('-8,-47 0,-49 8,-47 12,-30 13,-17 0,-15 -13,-17 -11,-30');
  pen.cover(shirt);
  pen.paper(shirt, colour, { cut: 10, shift: [1.6, 1.2] });
  pen.loop(shirt, { width: 2 });
  if (hasApron) {
    const apron = shape('-6,-39 7,-39 10,-13 -8,-13');
    pen.coverPolygon(apron);
    pen.polygon(apron, { width: 1.5 });
  } else {
    pen.line(0.6, -44, 1, -19, { width: 1.2 });
  }
}

function head(pen: Pen, { mood, hasMoustache, hasGlasses, hat }: Person) {
  pen.cover(ellipse(1, -59, 11.6, 11.4));
  cheek(pen, 5, -55, 3.2, 2.2);
  pen.circle(1, -59, 11.6, { width: 2 });
  eyes(pen, [4, -60.4], [9.4, -60.6], mood, 1.5);
  const nose = shape('11.8,-59 15.6,-57 11.6,-55.6');
  pen.curve(nose, { width: 1.6, wobble: 0.1 });
  if (hasMoustache) {
    const moustache = shape('2.4,-52.6 5.4,-55 8,-54 10.4,-55.2 13.6,-52.8');
    pen.curve(moustache, { width: 2.6, wobble: 0.1 });
  } else {
    pen.arc(6, -55, 3, 2.4, 0.4, 2.4, { width: 1.5, wobble: 0.1 });
  }
  if (hat) hats[hat](pen);
  else hair(pen);
  if (hasGlasses) {
    for (const x of [3.6, 10.4]) pen.circle(x, -60, 3.5, { width: 1.3, wobble: 0.2 });
  }
}

function hair(pen: Pen) {
  for (const [x, y] of shape('-6,-70 0,-71 6,-70')) pen.line(x, y, x + 2, y - 5, { width: 1.5 });
}

const hats = {
  beret(pen: Pen) {
    const beret = shape('-13,-65 -14,-71 -3,-75 9,-73.4 13,-68 6,-66 -3,-66.6');
    pen.cover(beret, pen.colours.ink);
    pen.line(-1, -74, 0.4, -78, { width: 2 });
  },
  cap(pen: Pen) {
    const cap = shape('-11,-63 -10,-70.6 0,-73.6 10,-69.6 12,-65.4 20,-63.6 12,-63 0,-65');
    pen.cover(cap);
    pen.paper(cap, pen.colours.yellow, { cut: 8, shift: [0.6, -0.6] });
    pen.loop(cap, { width: 1.9 });
  },
  chef(pen: Pen) {
    const hat = shape('-9,-67 -10,-74 -16,-80 -9,-88 0,-87 9,-90 17,-82 11,-74 11,-67.6');
    pen.cover(hat);
    pen.curve(hat, { width: 2 });
    pen.curve(shape('-9.6,-67 1,-65.4 11.6,-67.4'), { width: 2 });
  },
  helmet(pen: Pen) {
    const helmet = shape('-13,-60 -11,-69 -3,-75.4 8,-73.4 14.6,-65 11,-64 1.6,-65.6 -6,-62');
    pen.cover(helmet);
    pen.paper(helmet, pen.colours.yellow, { cut: 8, shift: [0.8, -0.8] });
    pen.loop(helmet, { width: 2 });
    pen.curve(shape('-8,-67 -4,-70 -1,-71'), { width: 2, wobble: 0.1 });
    pen.curve(shape('-1,-68 3,-70 6,-70.6'), { width: 2, wobble: 0.1 });
    const strap = shape('-5,-62 -3,-54 2,-48');
    pen.curve(strap, { width: 1.2 });
  },
  bun(pen: Pen) {
    const hair = shape(
      '-13,-53 -13.4,-65 -7,-72.6 4,-73.4 12.4,-66 8,-66.4 0,-67.6 -6,-63 -8.6,-54',
    );
    pen.cover(hair, pen.colours.ink);
    pen.dot(-8.6, -75.4, 5.6);
  },
};

/** A paint brush. The hand holds it at this place. */
export function brush(pen: Pen, [x, y]: Point, angle: number, colour = pen.colours.yellow) {
  pen.at(
    x,
    y,
    () => {
      pen.line(0, 12, 0, -14, { width: 2.4, wobble: 0.2 });
      const hair = shape('-3,-14 3,-14 3.4,-21 0,-26 -3.4,-21');
      pen.cover(hair, colour);
      pen.loop(hair, { width: 1.5 });
    },
    { angle },
  );
}
