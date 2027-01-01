import { clamp, easeInOut, mix } from '../../src/ui/motion';
import { animate } from '../../src/ui/render-loop';
import { Drawing } from '../drawing/drawing';
import { INK_ON_YELLOW, SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { circle, type Point, rectangle, roundedBox, shape } from '../drawing/shapes';
import type { Beginning } from '../engine/beginning';
import { person } from '../figures/person';
import { toHex } from '../format';

const MESSAGE_NAMES: Record<number, string> = {
  0: 'file ID',
  8: 'zone',
  21: 'event',
  23: 'device',
  206: 'field',
};
const FILE_HEADER_SIZE = 14;
/** The space between two wagons. */
const COUPLING = 26;
/** Milliseconds from one wagon to the next. */
const WALK = 900;

/**
 * The beginning of the file as a train. Every wagon is a message. Somebody walks over the wagons
 * and reads the first byte of each one.
 */
export class TrainDrawing extends Drawing {
  /** The message that is being read. */
  private step = 0;
  /** The place where the reader comes from. */
  private origin = 0;
  /** From 0 to 1 on the way to the next wagon. */
  private progress = 1;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly beginning: Beginning,
  ) {
    super(canvas);
  }

  goTo(step: number) {
    this.origin = this.place;
    this.step = step;
    this.progress = isPaused.peek() ? 1 : 0;
    let startTime: number | null = null;
    animate(now => {
      startTime ??= now;
      if (this.progress < 1) this.progress = Math.min(1, (now - startTime) / WALK);
      this.repaint();
      return this.progress < 1;
    });
  }

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor() {
    return 236;
  }

  private get ground() {
    return this.height - 22;
  }

  /** The width of a byte. */
  private get cell() {
    return this.isNarrow ? 20 : 25;
  }

  /** The left side of a wagon, seen from the beginning of the train. */
  private wagonAt(index: number) {
    return this.beginning.messages[index].offset * this.cell + (index + 1) * COUPLING;
  }

  /** Where the reader is, seen from the beginning of the train. */
  private get place() {
    return mix(this.origin, this.wagonAt(this.step), easeInOut(this.progress));
  }

  /** The train moves, so that the reader stays in the picture. */
  private get shift() {
    const { place, isNarrow } = this;
    const [first, second] = [this.wagonAt(0), this.wagonAt(1)];
    // At first, the locomotive is still in sight.
    const isAtStart = clamp(1 - (place - first) / (second - first), 0, 1);
    return mix(isNarrow ? 64 : 150, isNarrow ? 84 : 402, isAtStart) - place;
  }

  protected draw(pen: Pen, time: number) {
    const { width, ground, shift } = this;
    pen.begin('rails');
    pen.line(0, ground, width, ground, { width: 2.4 });
    const gap = 30;
    for (let x = (((shift % gap) + gap) % gap) - gap; x < width + gap; x += gap) {
      pen.line(x, ground + 6, x + 13, ground + 6, { width: 3 });
    }

    this.drawLocomotive(pen, time);
    this.beginning.messages.forEach(({ size }, i) => {
      const left = this.wagonAt(i) + shift;
      const isInView = left < width + 20 && left + size * this.cell > -20;
      if (isInView) this.drawWagon(pen, i, left);
    });
    this.drawReader(pen, time);
  }

  private drawReader(pen: Pen, time: number) {
    const { ground, progress } = this;
    const isWalking = progress < 1;
    const hop = isWalking ? Math.abs(Math.sin(progress * Math.PI * 5)) * 5 : 0;
    const x = this.place + this.shift + this.cell / 2;
    pen.begin('reader');
    pen.at(x - 3, ground - 74 - hop, () => {
      person(pen, {
        hat: 'cap',
        hasMoustache: true,
        walk: isWalking ? progress * 24 : undefined,
        leftHand: [16, 10],
        rightHand: isWalking ? [15, 6] : [15 + Math.sin(time * 9) * 1.6, 5],
      });
      const notebook = shape('12,-40 30,-42 31,-26 13,-24');
      pen.coverPolygon(notebook);
      pen.polygon(notebook, { width: 1.8 });
      for (const y of [-37, -33, -29]) pen.line(17, y, 26, y - 0.8, { width: 1 });
    });
  }

  /** The locomotive is the header of the file. It pulls to the left. */
  private drawLocomotive(pen: Pen, time: number) {
    const { ground, cell } = this;
    const { blue, yellow } = pen.colours;
    const right = this.wagonAt(0) + this.shift - COUPLING;
    const left = right - FILE_HEADER_SIZE * cell;
    if (right < -30) return;
    pen.begin('locomotive');
    const boiler = roundedBox(left, ground - 62, right - left - 62, 42, 14);
    pen.cover(boiler);
    pen.paper(boiler, yellow, { shift: [2, 1.4], cut: 24 });
    pen.loop(boiler, { width: 2.5 });
    const cabin: Point[] = [
      [right - 70, ground - 94],
      [right, ground - 94],
      [right - 4, ground - 18],
      [right - 66, ground - 18],
    ];
    pen.coverPolygon(cabin);
    pen.paperPolygon(cabin, blue, [2, 1.4]);
    pen.polygon(cabin, { width: 2.4 });
    const chimney: Point[] = [
      [left + 34, ground - 62],
      [left + 30, ground - 88],
      [left + 56, ground - 88],
      [left + 52, ground - 62],
    ];
    pen.coverPolygon(chimney);
    pen.polygon(chimney, { width: 2.2 });
    drawSmoke(pen, left + 44, ground - 98, time);
    this.drawBytes(pen, left + 4, ground - 41, { from: 0, count: FILE_HEADER_SIZE - 3 });
    pen.write('file header', right - 35, ground - 100, { size: 6.4, align: 'center' });
    for (const x of [left + 40, left + 92, right - 36]) this.drawWheel(pen, x, ground - 11, 12);
    drawCoupling(pen, right - 2, right + COUPLING + 2, ground - 22);
  }

  private drawWagon(pen: Pen, index: number, left: number) {
    const { ground, cell, beginning } = this;
    const { grey, page } = pen.colours;
    const { size, offset, isDefinition, type } = beginning.messages[index];
    const width = size * cell;
    const right = left + width;
    pen.begin(`wagon ${index}`);
    const body = rectangle(left, ground - 70, right, ground - 20);
    pen.coverPolygon(body);
    pen.paperPolygon(body, isDefinition ? grey : page, [2.4, 2]);
    pen.box(left, ground - 70, width, 50, isDefinition ? 3 : 8, { width: 2.4 });
    const title = `${isDefinition ? 'definition' : 'data'}: ${MESSAGE_NAMES[type]}`;
    pen.write(title, left + 8, ground - 55, { size: 6.6 });
    const isRead = index <= this.step;
    this.drawBytes(pen, left, ground - 32, {
      from: offset,
      count: size,
      header: isRead ? 0 : undefined,
      fieldCount: isRead && isDefinition ? 5 : undefined,
    });
    const wheels = [left + 22, right - 22];
    const manyWheels = [left + 26, left + 52, right - 52, right - 26];
    for (const x of width > 200 ? manyWheels : wheels) this.drawWheel(pen, x, ground - 10, 10);
    const isLast = index === beginning.messages.length - 1;
    if (!isLast) drawCoupling(pen, right, right + COUPLING, ground - 23);
  }

  private drawWheel(pen: Pen, x: number, y: number, radius: number) {
    const angle = this.place / 60;
    const dx = (radius - 3) * Math.cos(angle);
    const dy = (radius - 3) * Math.sin(angle);
    pen.cover(circle(x, y, radius));
    pen.circle(x, y, radius, { width: 2.4 });
    pen.line(x - dx, y - dy, x + dx, y + dy, { width: 1.3 });
    pen.dot(x, y, 2);
  }

  /** Writes bytes next to each other. The header byte and the number of fields can be marked. */
  private drawBytes(
    pen: Pen,
    left: number,
    y: number,
    {
      from,
      count,
      header,
      fieldCount,
    }: { from: number; count: number; header?: number; fieldCount?: number },
  ) {
    const { cell, beginning, width } = this;
    const { context, colours } = pen;
    context.font = `500 ${this.isNarrow ? 12 : 14}px ui-monospace, Menlo, Consolas, monospace`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    for (let i = 0; i < count; i++) {
      const x = left + (i + 0.5) * cell;
      if (x < -20 || x > width + 20) continue;
      if (i === header || i === fieldCount) {
        const half = cell / 2;
        const mark: Point[] = [
          [x - half + 1, y - 11],
          [x + half - 1, y - 11.6],
          [x + half - 1.6, y + 11],
          [x - half + 1.4, y + 11.4],
        ];
        pen.coverPolygon(mark, i === header ? SIGNAL_YELLOW : colours.blue);
      }
      context.fillStyle = i === header ? INK_ON_YELLOW : colours.ink;
      context.fillText(toHex(beginning.bytes[from + i]), x, y + 0.5);
    }
  }
}

function drawSmoke(pen: Pen, x: number, y: number, time: number) {
  for (let i = 0; i < 3; i++) {
    const age = (time * 0.22 + i / 3) % 1;
    pen.context.globalAlpha = (1 - age) * 0.8;
    pen.circle(x + age * 58, y - age * 46, 6 + age * 11, { width: 1.6 });
    pen.context.globalAlpha = 1;
  }
}

function drawCoupling(pen: Pen, left: number, right: number, y: number) {
  const chain: Point[] = [
    [left, y],
    [(left + right) / 2, y + 4],
    [right, y],
  ];
  pen.curve(chain, { width: 2.6 });
}
