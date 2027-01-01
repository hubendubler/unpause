import { CachedLayer } from '../../src/ui/layer';
import { clamp } from '../../src/ui/motion';
import { invalidate, type Painter } from '../../src/ui/render-loop';
import { Drawing } from '../drawing/drawing';
import { currentPalette, SIGNAL_YELLOW } from '../drawing/palette';
import { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { type Point, rectangle, shape } from '../drawing/shapes';
import { limb } from '../figures/limbs';
import { snoring } from '../figures/pause-pair';
import { brush, person } from '../figures/person';
import { shadow } from '../figures/scenery';

/** The chart on the easel. It is painted like the timeline of the app, with a cached layer. */
export class CachedChart implements Painter {
  /** Changes with the content of the chart. */
  version = 1;
  /** Where the pause begins, as a share of the width. */
  pause = 0.3;
  usesCache = true;
  onPaint = (_isChartPainted: boolean) => {};
  private readonly context: CanvasRenderingContext2D;
  private readonly layer = new CachedLayer();
  private width = 0;
  private height = 0;
  /** As a share of the width. */
  private pointer: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    const follow = ({ offsetX }: PointerEvent) => {
      this.pointer = clamp(offsetX / this.width, 0, 1);
      invalidate(this);
    };
    canvas.addEventListener('pointermove', follow);
    canvas.addEventListener('pointerdown', follow);
    canvas.addEventListener('pointerleave', () => {
      this.pointer = null;
      invalidate(this);
    });
  }

  private resize() {
    const { canvas } = this;
    const { clientWidth, clientHeight } = canvas;
    if (clientWidth === this.width && clientHeight === this.height) return;
    this.width = clientWidth;
    this.height = clientHeight;
    const ratio = Math.min(3, Math.max(1.5, devicePixelRatio));
    canvas.width = Math.round(clientWidth * ratio);
    canvas.height = Math.round(clientHeight * ratio);
    this.layer.resize(canvas.width, canvas.height);
    this.paint();
  }

  paint() {
    const { canvas, context, layer, width } = this;
    if (!width) return;
    const scale = canvas.width / width;
    let isChartPainted = false;
    // Without the cache, every picture counts as a new version.
    layer.drawOn(context, this.usesCache ? this.version : {}, () => {
      isChartPainted = true;
      layer.context.setTransform(scale, 0, 0, scale, 0, 0);
      this.drawChart(new Pen(layer.context, currentPalette()));
    });
    context.setTransform(scale, 0, 0, scale, 0, 0);
    if (this.pointer !== null) this.drawPointer(new Pen(context, currentPalette()), this.pointer);
    this.onPaint(isChartPainted);
  }

  private toY(share: number) {
    return this.height - 8 - speedAt(share) * (this.height - 40);
  }

  private drawChart(pen: Pen) {
    const { width, height, pause } = this;
    pen.coverPolygon(rectangle(0, 0, width, height));
    const count = 60;
    const curve = Array.from({ length: count + 1 }, (_, i): Point => [
      (i / count) * width,
      this.toY(i / count),
    ]);
    pen.begin('chart');
    pen.coverPolygon([[0, height], ...curve, [width, height]], pen.colours.yellow);
    pen.curve(curve, { width: 2.2, wobble: 0.4 });
    const [from, to] = [pause * width, (pause + 0.17) * width];
    const block = rectangle(from, 26, to, height);
    pen.coverPolygon(block);
    pen.hatch(block, { angle: -0.95, gap: 9, stroke: { width: 1.8 }, loose: 0.8 });
    for (const x of [from, to]) pen.line(x, 24, x, height, { width: 2 });
  }

  private drawPointer(pen: Pen, share: number) {
    const { width, height } = this;
    const x = share * width;
    const y = this.toY(share);
    pen.begin('pointer');
    pen.line(x, 6, x, height - 6, { width: 2 });
    pen.dot(x, y, 5.4);
    pen.dot(x, y, 3.2, SIGNAL_YELLOW);
    const text = `${(speedAt(share) * 40).toFixed(1)} km/h`;
    const isNearEdge = x > width - 90;
    if (isNearEdge) pen.write(text, x - 9, 22, { size: 7.6, align: 'right' });
    else pen.write(text, x + 9, 22, { size: 7.6 });
  }
}

/** A made-up curve. Both numbers are between 0 and 1. */
const speedAt = (x: number) =>
  0.6 + 0.2 * Math.sin(x * 9 + 0.6) + 0.1 * Math.sin(x * 23) + 0.05 * Math.sin(x * 57);

/** The painter next to the easel. He sleeps while the chart does not change. */
export class EaselDrawing extends Drawing {
  /** Seconds since the painter has painted. */
  private sinceWork = Infinity;

  work() {
    this.sinceWork = 0;
    this.repaint();
  }

  protected override onTick(seconds: number) {
    this.sinceWork += seconds;
  }

  protected heightFor(width: number) {
    return width < 560 ? 300 : 246;
  }

  protected draw(pen: Pen, time: number) {
    const { width, height } = this;
    const isNarrow = width < 560;
    const ground = height - 8;
    const right = isNarrow ? width - 6 : width - 196;
    const bottom = isNarrow ? 178 : ground - 32;
    drawEasel(pen, right, bottom, ground);
    pen.line(2, ground, width - 2, ground, { width: 2 });

    const isWorking = this.sinceWork < 0.9 && !isPaused.peek();
    const x = isNarrow ? width - 84 : width - 92;
    const painter = () => {
      if (isWorking) drawWorkingPainter(pen, time);
      else drawSleepingPainter(pen, time);
    };
    pen.begin('painter');
    shadow(pen, x, ground + 3, 46);
    pen.at(x, ground, painter, { scale: isNarrow ? 1 : 1.24 });
  }
}

function drawEasel(pen: Pen, right: number, bottom: number, ground: number) {
  pen.begin('easel');
  pen.line(30, bottom, 18, ground, { width: 3.2 });
  pen.line(right - 30, bottom, right - 18, ground, { width: 3.2 });
  const frame = rectangle(4, 6, right, bottom);
  pen.paperPolygon(frame, pen.colours.grey, [5, 4]);
  pen.polygon(frame, { width: 3 });
  pen.line(0, bottom + 4, right + 6, bottom + 4, { width: 3.6 });
}

const PAINTER = { hat: 'beret', hasMoustache: true } as const;

function drawWorkingPainter(pen: Pen, time: number) {
  const swing = Math.sin(time * 26) * 7;
  const figure = () => {
    person(pen, { ...PAINTER, rightHand: [20 + swing, -14 - swing * 0.6] });
    brush(pen, [29 + swing, -60 - swing * 0.6], 0.5 + swing * 0.03);
  };
  pen.at(0, 0, figure, { flip: true });
}

function drawSleepingPainter(pen: Pen, time: number) {
  const chair = shape('17,-52 15,-24 -10,-24');
  pen.lines(chair, { width: 2.4 });
  pen.line(15, -24, 17, 0, { width: 2.2 });
  pen.line(-9, -24, -11, 0, { width: 2.2 });
  const upperBody = () =>
    person(pen, {
      ...PAINTER,
      isHalf: true,
      mood: 'asleep',
      lean: Math.sin(time * 1.6) * 0.03 + 0.08,
      leftHand: [6, 17],
      rightHand: [6, 17],
    });
  pen.at(4, -8, upperBody, { flip: true });
  for (const x of [0, -5]) {
    pen.at(x, 0, () => {
      limb(pen, shape('2,-26 -11,-27 -14,-15 -14,-4'), { from: 7, to: 5.6 });
      const shoe = shape('-10,-5 -16,-6 -23,-1.6 -21,0.6 -10,0.6');
      pen.cover(shoe, pen.colours.ink);
    });
  }
  snoring(pen, -20, -88, time);
}
