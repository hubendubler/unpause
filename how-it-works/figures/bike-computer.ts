import type { Pen } from '../drawing/pen';
import { distance, ellipse, move, type Point, roundedBox, shape } from '../drawing/shapes';
import { cheek, eyes, type Mood } from './face';
import { joint, limb } from './limbs';

export interface BikeComputer {
  mood?: Mood;
  isPaused?: boolean;
  /** Where the tip of the pencil is. */
  pencilTip?: Point;
  pencilAngle?: number;
  leftHand?: Point;
  /** Is written on the display. */
  speed?: string;
  isPressed?: boolean;
}

const WIDTH = 94;
const HEIGHT = 132;
const LEFT = -WIDTH / 2;
/** Where the button for pausing is. */
export const PAUSE_BUTTON: Point = [-26, -35];

/** A bike computer with arms and legs. It stands on the ground at the origin. */
export function bikeComputer(pen: Pen, look: BikeComputer = {}) {
  const { pencilTip = [76, -33], pencilAngle = 0.55, leftHand = [-68, -94] } = look;
  for (const x of [-18, 18]) leg(pen, x);
  const leftShoulder: Point = [LEFT + 2, -78];
  const leftElbow = joint(leftShoulder, leftHand, 26, 24, 1);
  limb(pen, [leftShoulder, leftElbow, leftHand], { from: 9, to: 7 });
  pen.circle(...leftHand, 4.6, { width: 2 });

  pen.at(0, -20, () => {
    housing(pen);
    display(pen, look);
    buttons(pen, look.isPressed ?? false);
    if (look.isPaused) pauseSign(pen);
  });

  const shoulder: Point = [WIDTH / 2 - 2, -80];
  const hand: Point = [
    pencilTip[0] + PENCIL_LENGTH * Math.sin(pencilAngle),
    pencilTip[1] - PENCIL_LENGTH * Math.cos(pencilAngle),
  ];
  const bone = Math.max(28, distance(shoulder, hand) * 0.54);
  limb(pen, [shoulder, joint(shoulder, hand, bone, bone, 1), hand], { from: 9, to: 7 });
  pencil(pen, hand, pencilAngle);
}

function leg(pen: Pen, x: number) {
  limb(
    pen,
    [
      [x, -22],
      [x + 1, -12],
      [x, -4],
    ],
    { from: 9, to: 8 },
  );
  const shoe = move(shape('-7,-6 2,-9 13,-3 12,1 -7,1'), [x, 0]);
  pen.cover(shoe, pen.colours.ink);
  pen.loop(shoe, { width: 1.6 });
}

function housing(pen: Pen) {
  const body = roundedBox(LEFT, -HEIGHT, WIDTH, HEIGHT, 20);
  pen.cover(body);
  pen.paper(body, pen.colours.grey, { cut: 24, shift: [4, 3] });
  pen.loop(body, { width: 2.8, wobble: 1.3 });
}

/** The display is also the face. */
function display(pen: Pen, { speed = '24.1', mood = 'awake' }: BikeComputer) {
  const screen = roundedBox(LEFT + 11, -HEIGHT + 13, WIDTH - 22, 86, 8);
  pen.cover(screen);
  pen.loop(screen, { width: 2, wobble: 0.8 });
  pen.write(speed, 0, -HEIGHT + 41, { size: 12, align: 'center', width: 2.4 });
  pen.write('km/h', 0, -HEIGHT + 52, { size: 5, align: 'center', width: 1.3 });
  const level = -HEIGHT + 70;
  for (const x of [-20, 20]) cheek(pen, x, level + 7, 5, 3.4, 0.9);
  eyes(pen, [-12, level], [12, level], mood, 2.6);
  pen.arc(0, level + 6, 6, 5, 0.3, 2.85, { width: 2, wobble: 0.3 });
}

function buttons(pen: Pen, isPressed: boolean) {
  const [pauseX, pauseY] = [PAUSE_BUTTON[0], PAUSE_BUTTON[1] + 20];
  for (const x of [pauseX, 0, 26]) {
    const isPauseButton = x === pauseX;
    const button = ellipse(x, pauseY + (isPauseButton && isPressed ? 1.5 : 0), 9, 5.4);
    pen.cover(button);
    if (isPauseButton) pen.paper(button, pen.colours.yellow, { cut: 6, shift: [1, 1] });
    pen.loop(button, { width: 2 });
  }
}

function pauseSign(pen: Pen) {
  pen.at(LEFT, -HEIGHT, () => {
    const sign = shape('-14,-8 18,-12 20,14 -12,18');
    pen.coverPolygon(sign);
    pen.paperPolygon(sign, pen.colours.yellow, [2, 2]);
    pen.polygon(sign, { width: 2.2 });
    pen.line(-1, -3, 0, 10, { width: 5 });
    pen.line(8, -4, 9, 9, { width: 5 });
  });
}

/** From the hand to the tip. */
const PENCIL_LENGTH = 16;

function pencil(pen: Pen, [x, y]: Point, angle: number) {
  pen.at(
    x,
    y,
    () => {
      const shaft = shape('-3,-20 3,-20 3,8 0,16 -3,8');
      pen.coverPolygon(shaft);
      pen.paperPolygon(shape('-3,-20 3,-20 3,8 -3,8'), pen.colours.yellow, [0.6, 0.4]);
      pen.polygon(shaft, { width: 1.8 });
      pen.dot(0, 15, 1.5);
      pen.circle(0, 0, 4.8, { width: 2 });
    },
    { angle },
  );
}

/** A hand that points to the right. The tip of its finger is at the origin. */
export function pointingHand(pen: Pen) {
  const { page, yellow } = pen.colours;
  const sleeve = shape('-55,-12 -130,-9 -130,24 -54,15');
  pen.coverPolygon(sleeve);
  pen.paperPolygon(sleeve, yellow, [1.4, 1]);
  pen.line(-55, -12, -130, -9, { width: 2.2 });
  pen.line(-54, 15, -130, 24, { width: 2.2 });
  const cuff = roundedBox(-58, -14, 9, 31, 4);
  pen.cover(cuff);
  pen.loop(cuff, { width: 2.2 });
  const fist = shape('-25,-7 -36,-10 -47,-9 -51,1 -48,13 -38,18 -27,17 -21,11 -20,3');
  pen.cover(fist);
  pen.loop(fist, { width: 2.3 });

  const indexFinger = shape('-28,0 -13,0 -3.6,0');
  limb(pen, indexFinger, { from: 10.4, to: 8.8 });
  pen.dot(-4, 0, 4.4, page);
  pen.arc(-4, 0, 4.4, 4.4, -1.5, 1.5, { width: 2.1, wobble: 0.2 });
  for (const otherFinger of ['-20,5 -26,4.1 -30,6.5', '-21.6,10.5 -27.6,9.6 -31.6,12']) {
    pen.curve(shape(otherFinger), { width: 1.7, wobble: 0.3 });
  }
  const thumb = shape('-42,-7 -34,-14 -25,-12.6');
  limb(pen, thumb, { from: 8, to: 6.6 });
  pen.dot(-25.4, -12.6, 2.6, page);
  pen.arc(-25.4, -12.6, 3.3, 3.3, -1.5, 1.6, { width: 2, wobble: 0.2 });
}
