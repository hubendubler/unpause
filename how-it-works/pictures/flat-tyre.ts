import { mix } from '../../src/ui/motion';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle, roundedBox, shape } from '../drawing/shapes';
import { bike } from '../figures/cyclist';
import { person } from '../figures/person';
import { shadow } from '../figures/scenery';

const GROUND = 166;
const SCALE = 1.45;
const PUMP = 196;
const RIDER = 230;

/** A flat tyre that is being pumped up. */
export function flatTyre(pen: Pen, time: number) {
  /** How far the handle is down, from 0 to 1. */
  const stroke = 0.5 + 0.5 * Math.sin(time * 5);
  const handle = mix(96, 122, stroke);
  pen.begin('ground');
  pen.line(2, GROUND, 258, GROUND, { width: 2.2 });
  pen.begin('bike');
  pen.at(38, GROUND, () => drawBike(pen), { scale: 0.98 });
  drawPump(pen, handle);

  const reach = (RIDER - PUMP) / SCALE - 7;
  const height = (handle - GROUND) / SCALE + 42;
  const look = {
    hat: 'helmet',
    colour: pen.colours.yellow,
    lean: 0.04 + stroke * 0.05,
    rightHand: [reach, height] as Point,
    leftHand: [reach + 10, height] as Point,
  } as const;
  const rider = () => {
    shadow(pen, 0, 2, 36);
    pen.at(0, 0, () => person(pen, look), { flip: true });
  };
  pen.begin('rider');
  pen.at(RIDER, GROUND, rider, { scale: SCALE });
}

/** The front tyre is flat and has a plaster. */
function drawBike(pen: Pen) {
  bike(pen, { wheels: 0.4, pedals: 0.6 });
  pen.cover(shape('62,-9 84,-4 106,-9 112,1 84,3 57,1'));
  pen.curve(shape('63,-11 59,-3 65,0 84,0.6 103,0 109,-3 105,-11'), { width: 2.8 });
  const plaster = () => {
    const strip = roundedBox(-10, -4, 20, 8, 4);
    pen.cover(strip);
    pen.paper(strip, pen.colours.yellow, { cut: 6, shift: [0.6, 0.6] });
    pen.loop(strip, { width: 1.6 });
  };
  pen.at(104, -46, plaster, { angle: 0.8 });
}

function drawPump(pen: Pen, handle: number) {
  const hose = shape('193,158 172,163 152,152 128,156');
  pen.begin('pump');
  pen.curve(hose, { width: 2 });
  pen.line(PUMP, handle, PUMP, GROUND - 36, { width: 2.4 });
  const cylinder = rectangle(PUMP - 5, GROUND - 40, PUMP + 5, GROUND - 3);
  pen.coverPolygon(cylinder);
  pen.paperPolygon(cylinder, pen.colours.yellow, [0.8, 0.6]);
  pen.polygon(cylinder, { width: 2 });
  pen.line(PUMP - 14, GROUND - 2, PUMP + 14, GROUND - 2, { width: 3 });
  pen.line(PUMP - 12, handle, PUMP + 12, handle, { width: 4 });
}
