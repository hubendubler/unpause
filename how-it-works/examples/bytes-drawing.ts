import { clamp } from '../../src/ui/motion';
import type { Range } from '../../src/ui/store';
import { Drawing } from '../drawing/drawing';
import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle } from '../drawing/shapes';
import type { Comparison } from '../engine/comparison';
import { cafe, restingCyclist } from '../figures/cafe';
import { cyclist } from '../figures/cyclist';
import { pairOnRack, pausePair, sleepingPair } from '../figures/pause-pair';
import { townSign } from '../figures/scenery';

/** Unknown messages are striped, and repaired ones are yellow. */
type Kind = 'record' | 'unknown' | 'repaired';

/** Above: what the rider does. Below: the messages of the original and of the repaired file. */
export class BytesDrawing extends Drawing {
  /** The chosen message. */
  index = 0;
  onChoose = (_index: number) => {};

  constructor(
    canvas: HTMLCanvasElement,
    private readonly comparison: Comparison,
  ) {
    super(canvas);
    const choose = ({ offsetX }: PointerEvent) => {
      this.onChoose(clamp(Math.round(this.toIndex(offsetX)), 0, comparison.count - 1));
    };
    canvas.addEventListener('pointerdown', event => {
      canvas.setPointerCapture(event.pointerId);
      choose(event);
    });
    canvas.addEventListener('pointermove', event => {
      if (event.buttons) choose(event);
    });
  }

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    return width < 560 ? 214 : 268;
  }

  private toX(index: number) {
    return 8 + (index / (this.comparison.count - 1)) * (this.width - 16);
  }

  private toIndex(x: number) {
    return ((x - 8) / (this.width - 16)) * (this.comparison.count - 1);
  }

  private middle({ from, to }: Range) {
    return (this.toX(from) + this.toX(to)) / 2;
  }

  /** The four parts of the ride. */
  private get parts(): Record<'before' | 'break' | 'forgotten' | 'after', Range> {
    const { count, pauseAt, rideAt, resumeAt } = this.comparison;
    return {
      before: { from: 0, to: pauseAt },
      break: { from: pauseAt, to: rideAt },
      forgotten: { from: rideAt, to: resumeAt },
      after: { from: resumeAt, to: count - 1 },
    };
  }

  protected draw(pen: Pen, time: number) {
    const { isNarrow } = this;
    const ground = isNarrow ? 92 : 126;
    const space = isNarrow ? 27 : 31;
    const first = ground + space;
    const second = first + this.rowHeight + space;
    this.drawRide(pen, ground, time);
    this.drawRows(pen, first, second);
    this.drawChoice(pen, ground, first, second);
  }

  // --- the ride ----------------------------------------------------------------------------------

  /** The rider at the chosen second, with the same signs as at the top of the page. */
  private drawRide(pen: Pen, ground: number, time: number) {
    const { index, parts } = this;
    const scale = this.isNarrow ? 0.46 : 0.66;
    const isResting = index >= parts.break.from && index < parts.break.to;
    this.drawCaptions(pen, ground);
    this.drawSigns(pen, ground, scale * 0.94);

    pen.begin('café');
    const table = this.middle(parts.break);
    pen.at(
      table,
      ground,
      () => {
        cafe(pen, time);
        if (isResting) pen.at(-36, 0, () => restingCyclist(pen, time));
      },
      { scale },
    );
    if (isResting) {
      pen.begin('pair');
      pen.at(table + 84 * scale, ground, () => sleepingPair(pen, time), { scale });
      return;
    }
    this.drawWaitingPair(pen, ground, scale, time);
    this.drawRider(pen, ground, scale, time);
  }

  private drawCaptions(pen: Pen, ground: number) {
    const { isNarrow, parts } = this;
    const size = isNarrow ? 6.2 : 7.6;
    const write = (text: string, part: Range) =>
      pen.write(text, this.middle(part), size * 2.2, { size, align: 'center', width: 1.7 });
    pen.begin('ground');
    pen.line(2, ground, this.width - 2, ground, { width: 2.1 });
    write('break', parts.break);
    write(isNarrow ? 'still paused' : 'riding, but still paused', parts.forgotten);
    if (isNarrow) return;
    write('riding', parts.before);
    write('riding', parts.after);
  }

  private drawSigns(pen: Pen, ground: number, scale: number) {
    const { pauseAt, resumeAt } = this.comparison;
    pen.begin('signs');
    pen.at(this.toX(pauseAt), ground, () => townSign(pen, { side: -0.9 }), { scale });
    const end = { isExit: true, side: 0.9 };
    pen.at(this.toX(resumeAt), ground, () => townSign(pen, end), { scale });
  }

  /** The pair waits at the first sign, and waves at the second one. */
  private drawWaitingPair(pen: Pen, ground: number, scale: number, time: number) {
    const { index, comparison } = this;
    const { pauseAt, resumeAt } = comparison;
    pen.begin('pair');
    if (index < pauseAt) {
      const sleep = () => pausePair(pen, { lean: 0.07 }, { lean: -0.09 }, 20);
      pen.at(this.toX(pauseAt) + 34 * scale, ground, sleep, { scale });
    } else if (index >= resumeAt) {
      const rightArm: Point = [11, -15 + Math.sin(time * 9) * 3];
      const wave = () => pausePair(pen, { mood: 'happy' }, { mood: 'happy', rightArm }, 22);
      pen.at(this.toX(resumeAt) - 34 * scale, ground, wave, { scale });
    }
  }

  private drawRider(pen: Pen, ground: number, scale: number, time: number) {
    const { from, to } = this.parts.forgotten;
    const isPaused = this.index >= from && this.index < to;
    const mood = isPaused ? 'awake' : 'happy';
    pen.begin('rider');
    pen.at(
      this.toX(this.index) - 40 * scale,
      ground,
      () => {
        if (isPaused) pairOnRack(pen, time);
        pen.begin('rider');
        cyclist(pen, { pedals: time * 7, wheels: time * 10, time, wind: 0.9, mood });
      },
      { scale },
    );
  }

  // --- the messages ------------------------------------------------------------------------------

  private get rowHeight() {
    return this.isNarrow ? 23 : 28;
  }

  private drawRows(pen: Pen, first: number, second: number) {
    const { parts } = this;
    const lettering = { size: this.isNarrow ? 6.6 : 8, width: 1.9 };
    pen.begin('rows');
    pen.write('original file', 8, first - 8, lettering);
    pen.write('repaired file', 8, second - 8, lettering);
    this.drawMessages(pen, parts.before, first, 'record');
    this.drawMessages(pen, { from: parts.break.from, to: parts.forgotten.to }, first, 'unknown');
    this.drawMessages(pen, parts.after, first, 'record');
    this.drawMessages(pen, parts.before, second, 'record');
    this.drawMessages(pen, parts.break, second, 'unknown');
    this.drawMessages(pen, parts.forgotten, second, 'repaired');
    this.drawMessages(pen, parts.after, second, 'record');
  }

  /** One sheet per message would be too narrow, so every sheet stands for about 20 of them. */
  private drawMessages(pen: Pen, { from, to }: Range, top: number, kind: Kind) {
    const [left, right] = [this.toX(from), this.toX(to)];
    const bottom = top + this.rowHeight;
    const shape = rectangle(left, top, right, bottom);
    pen.begin(`messages ${from} ${top}`);
    fill(pen, shape, kind);
    const sheets = Math.round((right - left) / (this.isNarrow ? 9 : 12));
    for (let i = 1; i < sheets; i++) {
      const x = left + ((right - left) * i) / sheets;
      pen.line(x, top, x, bottom, { width: 1.1, wobble: 0.5 });
    }
    pen.polygon(shape, { width: 2 });
    this.drawType(pen, left, right, top, kind);
  }

  /** The type of the messages. It makes room for the chosen message. */
  private drawType(pen: Pen, left: number, right: number, top: number, kind: Kind) {
    const text = kind === 'unknown' ? '65280' : '20';
    const size = this.isNarrow ? 7 : 8.6;
    const half = pen.measure(text, size) / 2 + 6;
    const chosen = this.toX(this.index);
    const space = half + (this.isNarrow ? 9 : 13);
    let centre = (left + right) / 2;
    if (Math.abs(centre - chosen) < space) {
      centre = chosen - space - half > left ? chosen - space : chosen + space;
    }
    if (centre + half > right) return;

    const { page, yellow, ink } = pen.colours;
    const isYellow = kind === 'repaired';
    const bottom = top + this.rowHeight;
    const label: Point[] = [
      [centre - half, top + 4],
      [centre + half, top + 3.4],
      [centre + half, bottom - 3.6],
      [centre - half, bottom - 4],
    ];
    pen.coverPolygon(label, isYellow ? yellow : page);
    const colour = isYellow ? INK_ON_YELLOW : ink;
    const lettering = { size, align: 'center', width: 2, colour } as const;
    pen.write(text, centre, (top + bottom) / 2 + size * 0.5, lettering);
  }

  /** A line from the rider through the same message in both rows. */
  private drawChoice(pen: Pen, ground: number, first: number, second: number) {
    const { index, parts, rowHeight } = this;
    const x = this.toX(index);
    const isPaused = index >= parts.break.from && index < parts.forgotten.to;
    const isRiding = index >= parts.forgotten.from;
    pen.begin('chosen');
    pen.line(x, ground + 2, x, first - 7, { width: 1.7 });
    pen.line(x, first + rowHeight + 6, x, second - 7, { width: 1.7 });
    this.drawChosen(pen, x, first, isPaused ? 'unknown' : 'record');
    this.drawChosen(pen, x, second, !isPaused ? 'record' : isRiding ? 'repaired' : 'unknown');
    const tip = second + rowHeight + 19;
    pen.line(x, second + rowHeight + 6, x, tip, { width: 1.7 });
    const arrow: Point[] = [
      [x - 5, tip - 6],
      [x, tip],
      [x + 5, tip - 6],
    ];
    pen.lines(arrow, { width: 1.9 }, 0.3);
  }

  private drawChosen(pen: Pen, x: number, top: number, kind: Kind) {
    const half = this.isNarrow ? 7 : 9;
    const sheet = rectangle(x - half, top - 6, x + half, top + this.rowHeight + 6);
    fill(pen, sheet, kind);
    pen.polygon(sheet, { width: 2.8 });
  }
}

function fill(pen: Pen, shape: readonly Point[], kind: Kind) {
  const { blue, yellow } = pen.colours;
  pen.coverPolygon(shape);
  if (kind === 'repaired') pen.paperPolygon(shape, yellow, [0, 0]);
  if (kind === 'unknown') {
    pen.paperPolygon(shape, blue, [0, 0]);
    pen.hatch(shape, { angle: -0.95, gap: 9, stroke: { width: 1.5 }, loose: 0.6 });
  }
}
