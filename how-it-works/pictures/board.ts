import { noise } from '../drawing/noise';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle, shape } from '../drawing/shapes';
import { bar, snoring } from '../figures/pause-pair';
import { shadow } from '../figures/scenery';

const GROUND = 236;
const SCALE = 1.42;

/** One of the pair explains the repair on a board. The other one has fallen asleep. */
export function board(pen: Pen, time: number) {
  drawBoard(pen);
  pen.begin('files');
  pen.at(66, 54, () => drawFile(pen, true));
  pen.curve(shape('139,93 158,87 176,88 193,93'), { width: 2.4 });
  pen.lines(shape('184,85 194,93.4 183,100'), { width: 2.4 });
  pen.write('repair', 167, 79, { size: 7, align: 'center', width: 1.8 });
  pen.at(204, 54, () => drawFile(pen, false));
  drawSpeaker(pen, time);
  drawSleeper(pen, time);
}

function drawBoard(pen: Pen) {
  pen.begin('board');
  pen.line(4, GROUND, 336, GROUND, { width: 2.2 });
  pen.line(76, 30, 58, GROUND, { width: 3 });
  pen.line(262, 30, 280, GROUND, { width: 3 });
  const area = shape('46,22 292,18 294,166 44,168');
  pen.paperPolygon(area, pen.colours.grey, [5, 5]);
  pen.coverPolygon(area);
  pen.polygon(area, { width: 2.8 });
  pen.line(38, 170, 300, 168, { width: 3.4 });
}

/** A file with the curve of the speed. */
function drawFile(pen: Pen, hasGap: boolean) {
  const { blue, grey, yellow } = pen.colours;
  const page = shape('0,0 48,0 66,17 66,84 0,84');
  pen.coverPolygon(page);
  pen.paperPolygon(page, grey, [2, 2]);
  pen.polygon(page, { width: 2.2 });
  const foldedCorner = shape('48,0 49,17 66,17');
  pen.lines(foldedCorner, { width: 1.8 });
  pen.write('.fit', 9, 20, { size: 7.6, width: 1.9 });

  const bottom = 74;
  const curve = Array.from({ length: hasGap ? 5 : 12 }, (_, i): Point => [
    8 + i * 4.6,
    bottom - 24 - noise(61, i * 0.8) * 8,
  ]);
  const [first, last] = [curve[0], curve[curve.length - 1]];
  pen.coverPolygon([[first[0], bottom], ...curve, [last[0], bottom]], yellow);
  if (hasGap) {
    const gap = rectangle(26, 34, 59, bottom);
    pen.coverPolygon(gap, blue);
    pen.hatch(gap, { angle: -0.95, gap: 7, stroke: { width: 1.7 }, loose: 0.6 });
    pen.polygon(gap, { width: 1.5 });
  }
  pen.curve(curve, { width: 1.8 });
  pen.line(7, bottom, 60, bottom, { width: 1.8 });
}

/** Points at one file and then at the other. */
function drawSpeaker(pen: Pen, time: number) {
  const pointsLeft = Math.sin(time * 0.8) > 0;
  const figure = () => {
    shadow(pen, 0, 2, 30);
    if (pointsLeft)
      bar(pen, { mood: 'happy', lean: -0.05, leftArm: [-16, -20], rightArm: [7, 13] });
    else bar(pen, { mood: 'happy', lean: 0.05, leftArm: [-7, 13], rightArm: [17, -20] });
  };
  pen.begin('pointing');
  pen.at(166, GROUND, figure, { scale: SCALE });
  const sway = Math.sin(time * 6) * 2;
  const stick: [hand: Point, tip: Point] = pointsLeft
    ? [
        [139, 165],
        [122, 120 + sway],
      ]
    : [
        [195, 165],
        [212, 122 + sway],
      ];
  pen.line(...stick[0], ...stick[1], { width: 2.6 });
}

function drawSleeper(pen: Pen, time: number) {
  const figure = () => {
    shadow(pen, 0, 2, 30);
    bar(pen, { hasCap: true, lean: -0.2 + Math.sin(time * 1.4) * 0.03 });
  };
  pen.begin('sleeping');
  pen.at(306, GROUND, figure, { scale: SCALE });
  snoring(pen, 306, GROUND - 86, time);
}
