import { noise } from '../drawing/noise';
import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { ellipse, type Point, shape } from '../drawing/shapes';
import { pausePair } from '../figures/pause-pair';

const CENTRE = 118;

/** A cake with three layers, like the code. The upper ones stand on the lower ones. */
export function cake(pen: Pen, time: number) {
  const { blue, grey, yellow, ink } = pen.colours;
  pen.begin('plate');
  pen.curve(shape('14,196 24,203 118,206 212,203 222,196'), { width: 2.6 });
  pen.curve(shape('14,196 118,199 222,196'), { width: 1.6 });
  const layers = [
    { name: 'core', radius: 88, height: 42, colour: yellow, textColour: INK_ON_YELLOW },
    { name: 'engine', radius: 65, height: 38, colour: blue, textColour: ink },
    { name: 'ui', radius: 42, height: 34, colour: grey, textColour: ink },
  ];
  let bottom = 196;
  for (const { name, radius, height, colour, textColour } of layers) {
    pen.begin(name);
    pen.at(CENTRE, bottom, () => drawLayer(pen, radius, height, colour));
    const lettering = { size: 10, align: 'center', width: 2.3, colour: textColour } as const;
    pen.write(name, CENTRE, bottom - 7, lettering);
    bottom -= height;
  }

  const sway = (shift: number) => Math.sin(time * 2 + shift) * 0.05;
  const pair = () => {
    const rightArm: Point = [11, -12 + Math.sin(time * 7) * 3];
    pausePair(
      pen,
      { mood: 'happy', lean: sway(0) },
      { mood: 'happy', lean: sway(1), rightArm },
      21,
    );
  };
  pen.begin('pair');
  pen.at(CENTRE, bottom + 1, pair, { scale: 0.96 });
}

/** The middle of its bottom is at the origin. */
function drawLayer(pen: Pen, radius: number, height: number, colour: string) {
  const side: Point[] = [
    [-radius, -height],
    [radius, -height],
    [radius, -3],
    [radius * 0.6, 1.5],
    [0, 3],
    [-radius * 0.6, 1.5],
    [-radius, -3],
  ];
  pen.coverPolygon(side);
  pen.paperPolygon(side, colour, [1.6, 1]);
  for (const x of [-radius, radius]) pen.line(x, -height, x, -3, { width: 2.3 });
  const bottom: Point[] = [
    [-radius, -3],
    [-radius * 0.5, 2],
    [0, 3],
    [radius * 0.5, 2],
    [radius, -3],
  ];
  pen.curve(bottom, { width: 2.3 });

  // the icing runs down
  const drops = Math.round(radius / 7);
  const icing = Array.from({ length: drops * 2 + 1 }, (_, i): Point => [
    -radius + (i * radius) / drops,
    -height + (i % 2 ? 9 + noise(31, i + radius) * 4 : 4),
  ]);
  pen.cover([[-radius, -height - 1], ...icing, [radius, -height - 1], [0, -height - 6]]);
  pen.curve(icing, { width: 1.8 });
  pen.cover(ellipse(0, -height, radius, 6.5));
  pen.ellipse(0, -height, radius, 6.5, { width: 2.1 });
}
