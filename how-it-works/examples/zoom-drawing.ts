import type { OpenRide } from '../../src/engine/engine';
import { halve } from '../../src/engine/speed-curve';
import { chooseLevel } from '../../src/ui/curve';
import { clamp, mix } from '../../src/ui/motion';
import { Drawing } from '../drawing/drawing';
import { SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { type Point, shape } from '../drawing/shapes';
import { pausePair } from '../figures/pause-pair';

/** The app allows 1.7 pixels between two points. Here they are further apart, so that you see them. */
const LARGER_DISTANCE = 11 / 1.7;
/** The middle of the view, as a share of the ride. It is close to the first stop. */
const CENTRE = 0.245;

/** The speed curve with its points. A balloon rises above it when the reader zooms out. */
export class ZoomDrawing extends Drawing {
  /** Number of seconds in the picture. */
  span = 90;
  /** From 0 to 1. */
  balloonHeight = 0;
  private readonly levels: Float32Array[];

  constructor(
    canvas: HTMLCanvasElement,
    private readonly openRide: OpenRide,
  ) {
    super(canvas);
    this.levels = addLevels(openRide.speed.levels);
  }

  get level() {
    const secondsPerPixel = this.span / this.canvas.clientWidth;
    return chooseLevel(this.levels.length, secondsPerPixel * LARGER_DISTANCE).level;
  }

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    return width < 560 ? 210 : 250;
  }

  private get ground() {
    return this.height - 12;
  }

  protected draw(pen: Pen, time: number) {
    const { width, ground } = this;
    const points = this.createPoints();
    const [first, last] = [points[0], points[points.length - 1]];
    pen.begin('curve');
    pen.coverPolygon([[first[0], ground], ...points, [last[0], ground]], pen.colours.grey);
    pen.line(0, ground, width, ground, { width: 2 });
    for (let i = 1; i < points.length; i++) {
      pen.line(...points[i - 1], ...points[i], { width: 1.8, wobble: 0.3, taper: [0.5, 0.5] });
    }
    for (const [x, y] of points) {
      pen.dot(x, y, 3.7);
      pen.dot(x, y, 2.3, SIGNAL_YELLOW);
    }
    this.drawBalloon(pen, time);
  }

  private createPoints(): Point[] {
    const { width, ground, span, level, openRide } = this;
    const from = clamp(CENTRE * openRide.length - span / 2, 0, openRide.length - span);
    const speeds = this.levels[level];
    const step = 2 ** level;
    const first = Math.floor(from / step);
    const count = Math.ceil((from + span) / step) - first + 1;
    return Array.from({ length: count }, (_, k): Point => {
      const i = clamp(first + k, 0, speeds.length - 1);
      const x = (((first + k + 0.5) * step - from) / span) * width;
      return [x, ground - (speeds[i] / openRide.speed.top) * (ground - 74)];
    });
  }

  private drawBalloon(pen: Pen, time: number) {
    const { width, ground, isNarrow } = this;
    const x = width * 0.8 + Math.sin(time * 0.7) * 5;
    const lowest = ground - 34;
    const highest = isNarrow ? 104 : 118;
    const y = mix(lowest, highest, this.balloonHeight) + Math.sin(time * 1.1) * 2.5;
    pen.begin('balloon');
    pen.at(x, y, () => drawBalloon(pen), { scale: isNarrow ? 0.62 : 0.8 });
  }
}

/** There are fewer points here than in the app, so this drawing needs some more levels. */
function addLevels(levels: Float32Array[]): Float32Array[] {
  const result = [...levels];
  while (result.at(-1)!.length > 60) result.push(halve(result.at(-1)!));
  return result;
}

/** The basket is at the origin. */
function drawBalloon(pen: Pen) {
  const balloon = shape('-12,-58 -40,-88 -44,-120 -26,-146 0,-154 26,-146 44,-120 40,-88 12,-58');
  pen.line(-12, -58, -13, -16, { width: 1.4 });
  pen.line(12, -58, 13, -16, { width: 1.4 });
  pen.cover(balloon);
  pen.paper(balloon, pen.colours.yellow, { cut: 18, shift: [2, 1.4] });
  for (const bend of [-22, 0, 22]) {
    const seam: Point[] = [
      [bend * 0.36, -59],
      [bend * 1.05, -104],
      [bend * 0.4, -153],
    ];
    pen.curve(seam, { width: 1.5 });
  }
  pen.loop(balloon, { width: 2.4 });
  const passengers = () =>
    pausePair(pen, { mood: 'happy' }, { mood: 'happy', rightArm: [11, -9] }, 15);
  pen.at(0, -7, passengers, { scale: 0.62 });
  const basket = shape('-16,-17 16,-17 13,2 -13,2');
  pen.coverPolygon(basket);
  pen.polygon(basket, { width: 2.2 });
  pen.hatch(basket, { angle: 0, gap: 5, stroke: { width: 1.2 }, loose: 1 });
}
