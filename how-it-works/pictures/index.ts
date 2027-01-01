/** The small pictures next to the text. */

import { Spot } from '../drawing/drawing';
import type { Pen } from '../drawing/pen';
import { board } from './board';
import { cake } from './cake';
import { espresso } from './espresso';
import { flatTyre } from './flat-tyre';
import { jerseys } from './jerseys';
import { magnifier } from './magnifier';
import { measuringWheel } from './measuring-wheel';
import { parcels } from './parcels';
import { stopwatch } from './stopwatch';
import { trailer } from './trailer';

/** Draws a picture in the size that its canvas has in the HTML file. `time` is in seconds. */
type Picture = (pen: Pen, time: number) => void;

const PICTURES: Record<string, Picture> = {
  board,
  cake,
  espresso,
  flatTyre,
  jerseys,
  magnifier,
  measuringWheel,
  parcels,
  stopwatch,
  trailer,
};

export function drawPictures() {
  for (const canvas of document.querySelectorAll<HTMLCanvasElement>('canvas[data-picture]')) {
    new Spot(canvas, PICTURES[canvas.dataset.picture!]);
  }
}
