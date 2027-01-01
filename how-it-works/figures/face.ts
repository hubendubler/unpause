import type { Pen } from '../drawing/pen';
import { ellipse, type Point } from '../drawing/shapes';

export type Mood = 'awake' | 'asleep' | 'happy' | 'surprised';

export function eyes(pen: Pen, left: Point, right: Point, mood: Mood = 'awake', size = 1.9) {
  for (const [x, y] of [left, right]) {
    if (mood === 'asleep') {
      const lid = { width: 1.7, wobble: 0.2, taper: [1, 1] } as const;
      pen.arc(x, y - 0.8, size * 1.7, size * 1.1, 0.25, 2.9, lid);
    } else if (mood === 'happy') {
      const smile = { width: 1.8, wobble: 0.2, taper: [1, 1] } as const;
      pen.arc(x, y + 1.2, size * 1.5, size * 1.5, 3.5, 5.95, smile);
    } else {
      pen.dot(x, y, mood === 'surprised' ? size * 1.15 : size);
    }
  }
}

export function cheek(pen: Pen, x: number, y: number, rx: number, ry: number, opacity = 1) {
  pen.context.globalAlpha = opacity;
  pen.cover(ellipse(x, y, rx, ry), pen.colours.blush);
  pen.context.globalAlpha = 1;
}
