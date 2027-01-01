import type { Pen, Stroke } from '../drawing/pen';
import { between, ellipse, move, type Point, shape } from '../drawing/shapes';
import { cheek, eyes, type Mood } from './face';
import { joint, limb } from './limbs';

export interface Riding {
  /** Angle of the pedals in radians. */
  pedals?: number;
  /** Angle of the wheels in radians. */
  wheels?: number;
  /** Seconds, for the scarf. */
  time?: number;
  /** 1 at full speed, 0 when standing. Moves the scarf. */
  wind?: number;
  mood?: Mood;
}

export const WHEEL_RADIUS = 26;
const REAR: Point = [0, -WHEEL_RADIUS];
const FRONT: Point = [84, -WHEEL_RADIUS];
const CRANK: Point = [34, -25];
const HIP: Point = [23, -78];
const SHOULDER: Point = [55, -110];
const HAND: Point = [87, -77];

/** Rides to the right. The rear wheel touches the ground at the origin. */
export function cyclist(pen: Pen, riding: Riding = {}) {
  const { pedals = 0, time = 0, wind = 1, mood = 'awake' } = riding;
  wheels(pen, riding.wheels);
  leg(pen, pedalAt(pedals + Math.PI), pen.colours.grey);
  frame(pen, pedals);
  leg(pen, pedalAt(pedals), pen.colours.page);
  scarf(pen, [51, -117], time, wind);
  torso(pen);
  arm(pen);
  head(pen, [67, -135], mood);
}

// --- the bike --------------------------------------------------------------------------------------

export function bike(pen: Pen, riding: Riding = {}) {
  wheels(pen, riding.wheels);
  frame(pen, riding.pedals);
}

export function wheel(pen: Pen, [x, y]: Point, angle: number, radius = WHEEL_RADIUS) {
  pen.circle(x, y, radius, { width: 2.6, wobble: 1.1 });
  pen.circle(x, y, radius - 4.4, { width: 1, wobble: 0.7 });
  for (let i = 0; i < 5; i++) {
    const spoke = angle + (i / 5) * Math.PI * 2 + (i % 2) * 0.2;
    const [cos, sin] = [Math.cos(spoke), Math.sin(spoke)];
    const end = radius - 6;
    pen.line(x + 3 * cos, y + 3 * sin, x + end * cos, y + end * sin, { width: 1, wobble: 0.5 });
  }
  pen.dot(x, y, 2.6);
}

function wheels(pen: Pen, angle = 0) {
  wheel(pen, REAR, angle);
  wheel(pen, FRONT, angle + 0.7);
}

function frame(pen: Pen, pedals = 0) {
  const tube: Stroke = { width: 3, wobble: 0.7 };
  const [crankX, crankY] = CRANK;
  pen.line(...REAR, ...CRANK, { width: 2.2 });
  pen.line(...REAR, 25, -62, { width: 2.2 });
  pen.lines([CRANK, [23, -73]], tube, 1);
  pen.lines(shape('25,-61 70,-65'), tube, 1);
  pen.lines([CRANK, [73, -54]], tube, 1);
  pen.curve([...shape('68.5,-70 72,-58 75,-46'), FRONT], tube);
  const saddle: Stroke = { width: 5, wobble: 0.3, taper: [2, 5] };
  pen.curve(shape('12,-74 18,-75.6 27,-73.6 35,-74.6'), saddle);
  const handlebar = shape('68.5,-70 74,-76 84,-76 92,-74 93.5,-66 87,-62.5');
  pen.curve(handlebar, { width: 3, wobble: 0.4 });

  // chain and crank
  pen.circle(crankX, crankY, 7.4, { width: 1.8, wobble: 0.5 });
  pen.line(crankX, crankY - 7, 0, -WHEEL_RADIUS - 3.4, { width: 1 });
  pen.line(crankX, crankY + 7, 0, -WHEEL_RADIUS + 3.4, { width: 1 });
  for (const side of [0, Math.PI]) {
    pen.line(...CRANK, ...pedalAt(pedals + side), { width: 2.4, wobble: 0.3 });
  }
}

const pedalAt = (angle: number): Point => [
  CRANK[0] + 11 * Math.cos(angle),
  CRANK[1] + 11 * Math.sin(angle),
];

// --- the rider -------------------------------------------------------------------------------------

function leg(pen: Pen, foot: Point, skin: string) {
  const ankle: Point = [foot[0] - 3, foot[1] - 5];
  const knee = joint(HIP, ankle, 33, 33, -1);
  const bones = [HIP, between(HIP, knee, 0.5), knee, between(knee, ankle, 0.5), ankle];
  limb(pen, bones, { from: 13, to: 6.5, fill: skin });
  const shorts = [HIP, between(HIP, knee, 0.35), between(HIP, knee, 0.68)];
  limb(pen, shorts, { from: 15, to: 12.5, fill: pen.colours.ink });
  const shoe = move(shape('-8,-6 -2,-8 5,-4 9,-1 2,1.4 -8,0.6'), foot);
  pen.cover(shoe, skin);
  pen.loop(shoe, { width: 2 });
}

function torso(pen: Pen) {
  const jersey = shape('11,-81 18,-97 36,-113 55,-121 64,-112 57,-99 43,-87 33,-74 19,-71');
  pen.cover(jersey);
  pen.paper(jersey, pen.colours.yellow, { shift: [2, 1.6] });
  pen.loop(jersey, { width: 2.4 });
  const shade = shape('22,-90 30,-103 36,-99 32,-86 24,-76');
  pen.hatch(shade, { angle: 0.7, gap: 4.4, stroke: { width: 1.1 } });
}

function arm(pen: Pen) {
  const elbow = joint(SHOULDER, HAND, 23, 25, 1);
  limb(pen, [SHOULDER, elbow, HAND], { from: 9, to: 6 });
  const sleeve = [SHOULDER, between(SHOULDER, elbow, 0.62)];
  limb(pen, sleeve, { from: 12, to: 10, fill: pen.colours.yellow });
  pen.circle(HAND[0] + 1, HAND[1] - 1, 4, { width: 2 });
}

function scarf(pen: Pen, [x, y]: Point, time: number, wind: number) {
  const { blue } = pen.colours;
  const length = 46 * (0.3 + 0.7 * wind);
  const points = Array.from({ length: 6 }, (_, i): Point => {
    const share = i / 5;
    const wave = Math.sin(time * 7 - i * 1.1) * share * 6;
    const fall = share * share * 34 * (1 - wind) - share * 4 * wind;
    return [x - share * length, y + wave + fall];
  });
  limb(pen, points, { from: 7, to: 10, fill: blue });
  const [endX, endY] = points[5];
  for (const row of [-3.4, 0, 3.4]) {
    pen.line(endX, endY + row, endX - 6, endY + row * 1.3, { width: 1.3, wobble: 0.3 });
  }
  limb(pen, move(shape('-4,3 5,5 14,1'), [x, y]), { from: 8, to: 7, fill: blue });
}

/** A head that looks to the right, with a helmet. */
export function head(pen: Pen, [x, y]: Point, mood: Mood = 'awake') {
  pen.at(x, y, () => {
    pen.cover(ellipse(0, 0, 16.5, 16));
    cheek(pen, 5, 6, 4.4, 3, 0.9);
    pen.circle(0, 0, 16.5, { width: 2.3 });
    eyes(pen, [5.4, -1], [12.4, -1.2], mood);
    pen.curve(shape('15.6,0.5 20.5,3.4 15.4,5'), { width: 1.9, wobble: 0.2 });
    if (mood === 'surprised') pen.circle(8, 9.4, 2, { width: 1.6 });
    else pen.arc(7.4, 6.4, 4.6, 3.4, 0.35, 2.5, { width: 1.8, wobble: 0.2 });

    const helmet = shape('-19,-1 -17,-14 -5,-22.5 10,-20 19,-8.4 14,-7 1,-9 -10,-4.5');
    pen.cover(helmet);
    pen.paper(helmet, pen.colours.yellow, { cut: 11, shift: [1.2, -1.4] });
    pen.loop(helmet, { width: 2.4 });
    for (const vent of [
      '-11,-12 -6,-15.8 -3,-17.6',
      '-3,-12.6 2.5,-15.8 6,-17',
      '7,-11.6 11,-13.3 13,-13',
    ]) {
      pen.curve(shape(vent), { width: 2.6, wobble: 0.2 });
    }
    const strap = shape('-8,-5 -6,6 1,15');
    pen.curve(strap, { width: 1.4 });
  });
}
