import type { Pen } from '../drawing/pen';
import { rectangle, shape } from '../drawing/shapes';
import { cyclist } from '../figures/cyclist';
import { movingGround } from './moving-ground';

const GROUND = 190;

/** A cyclist rides fast with a tower of parcels. */
export function parcels(pen: Pen, time: number) {
  movingGround(pen, GROUND, 236, time * 130);
  pen.begin('speed');
  for (let i = 0; i < 4; i++) {
    const x = ((time * 1.6 + i * 0.27) % 1) * 26;
    const y = 74 + i * 27;
    pen.line(44 - x, y, 22 - x, y, { width: 2 });
  }
  pen.at(92, GROUND, () => {
    drawTower(pen, time);
    pen.begin('rider');
    cyclist(pen, { pedals: time * 11, wheels: time * 15, time: time * 1.4, mood: 'happy' });
  });
}

function drawTower(pen: Pen, time: number) {
  const { blue, grey, page, yellow } = pen.colours;
  const sizes = [
    { width: 46, height: 27, shift: 0, colour: blue },
    { width: 38, height: 24, shift: 2, colour: page },
    { width: 42, height: 22, shift: -2, colour: grey },
    { width: 28, height: 20, shift: 3, colour: yellow },
  ];
  const sway = Math.sin(time * 7) * 1.6;
  pen.begin('rack');
  pen.lines(shape('-30,-57 20,-60'), { width: 2.8 }, 1);
  pen.line(-22, -56, -1, -28, { width: 1.8 });
  let bottom = -60;
  sizes.forEach(({ width, height, shift, colour }, i) => {
    const x = -8 + shift - (i + 1) * 2.2 + sway * i * 0.6;
    const angle = -0.03 * (i + 1) + sway * 0.006 * i;
    pen.begin(`box ${i}`);
    pen.at(x, bottom, () => drawParcel(pen, width, height, colour), { angle });
    bottom -= height - 0.5;
  });
}

/** Its bottom is at the origin. */
function drawParcel(pen: Pen, width: number, height: number, colour: string) {
  const half = width / 2;
  const box = rectangle(-half, -height, half, 0);
  pen.coverPolygon(box);
  pen.paperPolygon(box, colour, [1.4, 1]);
  pen.polygon(box, { width: 2.2 });
  pen.line(0, -height, 0, 0, { width: 1.5 });
  pen.line(-half, -height * 0.55, half, -height * 0.55, { width: 1.5 });
}
