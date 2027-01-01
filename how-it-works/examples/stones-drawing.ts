import { clamp } from '../../src/ui/motion';
import type { Range } from '../../src/ui/store';
import { Drawing } from '../drawing/drawing';
import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle } from '../drawing/shapes';
import { cyclist } from '../figures/cyclist';

/** A road with kilometre stones. Two flags mark a part of it. */
export class StonesDrawing extends Drawing {
  override isSmooth = true;
  /** The stones with the flags. */
  range: Range = { from: 0, to: 1 };
  onMove = (_range: Range) => {};
  private held: keyof Range | null = null;
  /** How far the rider has come between the flags. 1 is the second flag. */
  private way = 0;

  /** `numbers` are the ones on the stones, and `steps` those between them. */
  constructor(
    canvas: HTMLCanvasElement,
    private readonly numbers: ArrayLike<number>,
    private readonly steps: number[],
  ) {
    super(canvas);
    canvas.addEventListener('pointerdown', ({ pointerId, offsetX }) => {
      canvas.setPointerCapture(pointerId);
      const stone = this.stoneAt(offsetX);
      const { from, to } = this.range;
      this.held = Math.abs(stone - from) < Math.abs(stone - to) ? 'from' : 'to';
      this.moveFlag(stone);
    });
    canvas.addEventListener('pointermove', ({ buttons, offsetX }) => {
      if (buttons) this.moveFlag(this.stoneAt(offsetX));
    });
    canvas.addEventListener('pointerup', () => {
      this.held = null;
    });
  }

  private moveFlag(stone: number) {
    const { from, to } = this.range;
    if (this.held === 'from') this.onMove({ from: Math.min(stone, to - 1), to });
    if (this.held === 'to') this.onMove({ from, to: Math.max(stone, from + 1) });
  }

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    return width < 560 ? 176 : 214;
  }

  private toX(stone: number) {
    const margin = this.isNarrow ? 20 : 40;
    return margin + (stone / this.steps.length) * (this.width - 2 * margin);
  }

  private stoneAt(x: number) {
    const { length } = this.steps;
    const [first, last] = [this.toX(0), this.toX(length)];
    return clamp(Math.round(((x - first) / (last - first)) * length), 0, length);
  }

  protected override onTick(seconds: number) {
    this.way += seconds * 0.32;
    if (this.way > 1.25) this.way = 0;
  }

  protected draw(pen: Pen, time: number) {
    const { width, height, range, steps } = this;
    const ground = height - 46;
    const marked = rectangle(this.toX(range.from), ground - 5, this.toX(range.to), ground + 6);
    pen.begin('road');
    pen.paperPolygon(marked, pen.colours.yellow, [0, 0]);
    for (const y of [ground - 6, ground + 7]) pen.line(2, y, width - 2, y, { width: 2 });
    this.drawRider(pen, ground, time);
    for (let i = 0; i <= steps.length; i++) this.drawStone(pen, i, ground);
    this.drawFlag(pen, 'from', ground, time);
    this.drawFlag(pen, 'to', ground, time);
  }

  /** The rider covers the marked part again and again. */
  private drawRider(pen: Pen, ground: number, time: number) {
    const { way, range, isNarrow } = this;
    const scale = isNarrow ? 0.4 : 0.56;
    const start = this.toX(range.from);
    const length = this.toX(range.to) - start;
    const x = start + clamp(way, 0, 1) * length;
    const distance = way * length;
    const riding = {
      pedals: distance * 0.05,
      wheels: distance * 0.09,
      time,
      mood: 'happy',
    } as const;
    pen.begin('rider');
    pen.at(x - 42 * scale, ground - 5, () => cyclist(pen, riding), { scale });
  }

  private drawStone(pen: Pen, index: number, ground: number) {
    const { range, numbers, steps, isNarrow } = this;
    const { ink, yellow } = pen.colours;
    const x = this.toX(index);
    const isMarked = index === range.from || index === range.to;
    const [half, height] = isNarrow ? [13.5, 24] : [24, 38];
    const bottom = ground + 20;
    const stone: Point[] = [
      [x - half, bottom],
      [x - half, ground - height * 0.42],
      [x - half * 0.6, ground - height * 0.8],
      [x, ground - height * 0.92],
      [x + half * 0.6, ground - height * 0.8],
      [x + half, ground - height * 0.42],
      [x + half, bottom],
    ];
    pen.begin(`stone ${index}`);
    pen.cover(stone);
    if (isMarked) pen.paper(stone, yellow, { cut: 9, shift: [1.4, 1] });
    pen.curve([stone[0], ...stone, stone[6]], { width: 2.2 });
    pen.line(x - half - 2, bottom, x + half + 2, bottom, { width: 2 });
    pen.write(String(numbers[index]), x, ground + (isNarrow ? 5 : 6), {
      size: isNarrow ? 5.8 : 8.8,
      align: 'center',
      width: isNarrow ? 1.6 : 2.1,
      colour: isMarked ? INK_ON_YELLOW : ink,
    });

    if (index === steps.length) return;
    const isInside = index >= range.from && index < range.to;
    pen.write(`+${steps[index]}`, (x + this.toX(index + 1)) / 2, ground + 38, {
      size: isNarrow ? 4.9 : 7.6,
      align: 'center',
      width: isInside ? 2.3 : 1.4,
    });
  }

  private drawFlag(pen: Pen, end: keyof Range, ground: number, time: number) {
    const { range, isNarrow } = this;
    const pole = this.toX(range[end]);
    const top = ground - (isNarrow ? 92 : 124);
    const isLast = end === 'to';
    const direction = isLast ? 1 : -1;
    const flutter = Math.sin(time * 6 + (isLast ? 1 : 0)) * 2.4;
    const length = isNarrow ? 20 : 30;
    const middle = pole + direction * length * 0.5;
    const tip = pole + direction * length;
    const flag: Point[] = [
      [pole, top],
      [middle, top + 3 + flutter],
      [tip, top + 1],
      [tip - direction * 5, top + 9 - flutter * 0.5],
      [tip, top + 18],
      [middle, top + 16 + flutter],
      [pole, top + 18],
    ];
    pen.begin(`flag ${end}`);
    pen.line(pole, ground - (isNarrow ? 22 : 34), pole, top, { width: 2.4 });
    pen.coverPolygon(flag, pen.colours.blue);
    pen.polygon(flag, { width: 1.9 });
  }
}
