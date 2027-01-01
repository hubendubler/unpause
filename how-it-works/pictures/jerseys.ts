import type { Pen } from '../drawing/pen';
import { type Point, shape } from '../drawing/shapes';

const GROUND = 176;
const PATTERNS = ['stripes', 'dots', 'plain'] as const;

/** Jerseys with different patterns on a clothes line. */
export function jerseys(pen: Pen, time: number) {
  const lineAt = (x: number) => 34 + 13 * (1 - ((x - 125) / 111) ** 2);
  const line = Array.from({ length: 9 }, (_, i): Point => {
    const x = 14 + i * 27.8;
    return [x, lineAt(x)];
  });
  pen.begin('line');
  pen.line(3, GROUND, 247, GROUND, { width: 2.2 });
  pen.line(16, GROUND, 13, 26, { width: 3 });
  pen.line(234, GROUND, 237, 26, { width: 3 });
  pen.curve(line, { width: 1.7 });

  PATTERNS.forEach((pattern, i) => {
    const x = 61 + i * 64;
    const angle = Math.sin(time * 1.5 + i * 0.9) * 0.05 + 0.02;
    pen.begin(pattern);
    pen.at(x, lineAt(x) + 1, () => drawJersey(pen, pattern), { angle });
  });

  // One has fallen down.
  const sock = shape('190,152 199,151 200,163 210,169 208,175 194,174 189,167');
  pen.begin('sock');
  pen.cover(sock);
  pen.loop(sock, { width: 2 });
  pen.line(190, 157, 199, 156, { width: 1.6 });
}

function drawJersey(pen: Pen, pattern: (typeof PATTERNS)[number]) {
  const { blue, red, yellow } = pen.colours;
  const jersey = shape(
    '-8,0 0,6 8,0 16,2 29,17 20,27 15.6,22 16,64 -16,64 -15.6,22 -20,27 -29,17 -16,2',
  );
  pen.coverPolygon(jersey);
  if (pattern === 'plain') {
    pen.paperPolygon(jersey, yellow, [1.4, 1]);
    pen.line(0, 7, 0.6, 34, { width: 1.3 });
  }
  if (pattern === 'stripes') {
    pen.paperPolygon(jersey, blue, [1.4, 1]);
    pen.hatch(jersey, { angle: -0.95, gap: 8, stroke: { width: 2.4 }, loose: 0.6 });
  }
  if (pattern === 'dots') {
    for (let row = 0; row < 5; row++) {
      const shift = row % 2 ? 3.6 : -1;
      for (const x of [-10, 0, 10]) pen.dot(x + shift, 14 + row * 11, 3.1, red);
    }
    for (const x of [-21, 21]) pen.dot(x, 17, 2.8, red);
  }
  pen.polygon(jersey, { width: 2.1 });
  for (const peg of [-12, 12]) pen.line(peg, -6, peg + 0.6, 6, { width: 3.4 });
}
