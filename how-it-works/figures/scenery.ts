import { INK_ON_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle } from '../drawing/shapes';

/** A scribbled shadow on the ground. */
export function shadow(pen: Pen, x: number, y: number, width: number) {
  const steps = Math.max(4, Math.round(width / 7));
  const zigzag = Array.from({ length: steps + 1 }, (_, i): Point => [
    x - width / 2 + (i / steps) * width,
    y + (i % 2 ? 2.6 : -0.6),
  ]);
  pen.curve(zigzag, { width: 1.2, wobble: 0.5 });
}

interface TownSign {
  /** On the way out of a town, its name is crossed out. */
  isExit?: boolean;
  height?: number;
  /** From -1 to 1. Moves the sign to one side of its place. */
  side?: number;
}

/** The sign that gave the app its look. */
export function townSign(pen: Pen, { isExit = false, height = 62, side = 0 }: TownSign = {}) {
  const width = 66;
  const left = -width / 2 + side * 24;
  for (const x of [left + 13, left + width - 13]) {
    pen.line(x, 0, x, -height + 28, { width: 2.6, wobble: 0.5 });
  }
  pen.at(left, -height, () => {
    const plate = rectangle(0, 0, width, 31);
    pen.coverPolygon(plate);
    pen.paperPolygon(plate, pen.colours.yellow, [1.4, 1]);
    pen.box(0, 0, width, 31, 5, { width: 2.2 });
    const lettering = { size: 9.4, align: 'center', width: 2.3, colour: INK_ON_YELLOW } as const;
    pen.write('Pause', width / 2, 21.5, lettering);
    if (isExit) {
      pen.line(3, 28.5, width - 3, 2.5, { width: 4.2, colour: pen.colours.red, wobble: 0.5 });
    }
  });
}
