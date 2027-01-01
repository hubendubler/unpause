import type { Pen } from '../drawing/pen';

/** The ground, with short lines that move to the left. */
export function movingGround(pen: Pen, y: number, width: number, distance: number) {
  const length = width + 40;
  pen.begin('ground');
  pen.line(2, y, width - 2, y, { width: 2.2 });
  for (let i = 0; i < 7; i++) {
    const place = (i * 47 - distance) % length;
    const x = ((place + length) % length) - 20;
    if (x < 4 || x > width - 18) continue;
    const row = y + 5 + (i % 3) * 2.4;
    pen.line(x, row, x + 12, row, { width: 1.4 });
  }
}
