import { noise } from '../drawing/noise';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle, shape } from '../drawing/shapes';
import { limb } from '../figures/limbs';
import { person } from '../figures/person';
import { shadow } from '../figures/scenery';

const GROUND = 186;
const SCALE = 1.55;
const RADIUS = 25;

/** Somebody looks at the new file through a magnifying glass. */
export function magnifier(pen: Pen, time: number) {
  pen.begin('ground');
  pen.line(2, GROUND, 236, GROUND, { width: 2.2 });
  pen.line(46, 144, 34, GROUND, { width: 2.8 });
  pen.line(116, 144, 128, GROUND, { width: 2.8 });
  drawFile(pen);
  const figure = () => {
    shadow(pen, 0, 2, 38);
    const look = { hat: 'bun', hasGlasses: true, hasRightArm: false } as const;
    pen.at(0, 0, () => person(pen, look), { flip: true });
  };
  pen.begin('person');
  pen.at(202, GROUND, figure, { scale: SCALE });

  const x = 86 + Math.sin(time * 0.8 + 0.5) * 28;
  const y = 82 + Math.sin(time * 1.3) * 6;
  drawLens(pen, x, y);
  drawArm(pen, x + RADIUS * 0.8, y + RADIUS * 0.68);
}

function drawFile(pen: Pen) {
  const { blue, grey, yellow } = pen.colours;
  const page = shape('16,46 142,42 144,142 18,144');
  pen.begin('file');
  pen.paperPolygon(page, grey, [4, 4]);
  pen.coverPolygon(page);
  pen.polygon(page, { width: 2.4 });
  const curve = Array.from({ length: 21 }, (_, i): Point => [
    24 + i * 5.6,
    88 - noise(71, i * 0.55) * 14,
  ]);
  pen.coverPolygon([[24, 134], ...curve, [136, 134]], yellow);
  pen.curve(curve, { width: 2 });
  const pause = rectangle(58, 66, 82, 134);
  pen.coverPolygon(pause);
  pen.paperPolygon(pause, blue, [0, 0]);
  pen.hatch(pause, { angle: -0.95, gap: 8, stroke: { width: 1.9 }, loose: 0.6 });
  pen.polygon(pause, { width: 1.8 });
  pen.write('.fit', 25, 62, { size: 7.6, width: 1.9 });
}

/** The lens shows the same file, but larger. */
function drawLens(pen: Pen, x: number, y: number) {
  const { context, colours } = pen;
  const zoom = 1.7;
  context.save();
  context.beginPath();
  context.arc(x, y, RADIUS, 0, 2 * Math.PI);
  context.clip();
  context.fillStyle = colours.page;
  context.fill();
  pen.at(x - x * zoom, y - y * zoom, () => drawFile(pen), { scale: zoom });
  context.restore();
  pen.begin('lens');
  pen.circle(x, y, RADIUS + 1, { width: 4 });
  pen.arc(x - 1, y - 1, RADIUS - 6, RADIUS - 6, 3.6, 4.6, { width: 1.8 });
}

/** The handle begins at this place. */
function drawArm(pen: Pen, x: number, y: number) {
  const hand: Point = [x + 25, y + 18];
  pen.line(x, y, ...hand, { width: 6.4 });
  const shoulder: Point = [202 - 7 * SCALE, GROUND - 42 * SCALE];
  const elbow: Point = [(shoulder[0] + hand[0]) / 2 + 2, Math.max(shoulder[1], hand[1]) + 9];
  limb(pen, [shoulder, elbow, hand], { from: 9, to: 7.6 });
  pen.dot(...hand, 4.2);
}
