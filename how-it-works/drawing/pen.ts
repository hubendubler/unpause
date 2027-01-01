/**
 * An ink pen for canvas. It turns simple shapes into uneven strokes, as if somebody had drawn them
 * by hand, and cuts shapes out of coloured paper.
 */

import { ADVANCE, DEFAULT_ADVANCE, GLYPHS, X_HEIGHT } from './letters';
import { hash, noise } from './noise';
import type { Palette } from './palette';
import { ellipse, normalAt, type Point, roundedBox } from './shapes';
import { resample, spline } from './spline';

export interface Stroke {
  /** The width of the nib in pixels. */
  width?: number;
  colour?: string;
  /** How far the hand drifts from the shape, in pixels. */
  wobble?: number;
  /** The first and the last pixels of a stroke, in which it gets thinner. */
  taper?: readonly [start: number, end: number];
}

interface Placement {
  /** In radians. */
  angle?: number;
  scale?: number;
  /** Draws it mirrored. */
  flip?: boolean;
}

interface Hatching {
  /** Direction of the lines in radians. */
  angle?: number;
  /** Distance between the lines. */
  gap?: number;
  stroke?: Stroke;
  /** How far the lines can end before the edge. */
  loose?: number;
}

interface Cut {
  /** Length of the straight pieces of the edge. */
  cut?: number;
  /** How far the paper lies next to the lines. */
  shift?: Point;
}

interface Lettering {
  /** The height of small letters like x. */
  size?: number;
  align?: 'left' | 'center' | 'right';
  width?: number;
  colour?: string;
}

/** The distance between two samples of a line in pixels. */
const STEP = 2.4;
const DEFAULT_WIDTH = 2.3;
/** How far letters lean to the right. */
const SLANT = 0.05;

export class Pen {
  /** Changes a few times per second, so that the lines seem to be drawn again and again. */
  variant = 0;
  private seed = 1;
  private count = 0;

  constructor(
    readonly context: CanvasRenderingContext2D,
    readonly colours: Palette,
  ) {}

  /** Everything after this call looks the same in every frame, whatever was drawn before. */
  begin(name: string) {
    let seed = 7;
    for (let i = 0; i < name.length; i++) seed = (Math.imul(seed, 31) + name.charCodeAt(i)) | 0;
    this.seed = seed;
    this.count = 0;
  }

  /** Draws something in its own coordinates. */
  at(x: number, y: number, draw: () => void, { angle = 0, scale = 1, flip }: Placement = {}) {
    const { context } = this;
    context.save();
    context.translate(x, y);
    if (angle) context.rotate(angle);
    if (scale !== 1 || flip) context.scale(flip ? -scale : scale, scale);
    draw();
    context.restore();
  }

  // --- strokes -----------------------------------------------------------------------------------

  /** A smooth line through the points. A point that is given twice becomes a corner. */
  curve(points: readonly Point[], stroke?: Stroke) {
    this.ink(resample(spline(points, false), STEP), stroke);
  }

  /** A closed shape. The end of the line runs a little past its beginning. */
  loop(points: readonly Point[], stroke?: Stroke) {
    const samples = resample(spline(points, true), STEP);
    const overlap = Math.min(samples.length - 1, 3 + Math.floor(this.random() * 4));
    this.ink([...samples, ...samples.slice(0, overlap)], stroke);
  }

  /** Straight lines between the points. Each one is a stroke of its own that runs a bit too far. */
  lines(points: readonly Point[], stroke?: Stroke, overshoot = 1.6) {
    for (let i = 1; i < points.length; i++) {
      const [x1, y1] = points[i - 1];
      const [x2, y2] = points[i];
      const [dx, dy] = [x2 - x1, y2 - y1];
      const length = Math.hypot(dx, dy) || 1;
      const before = (overshoot * (0.3 + this.random())) / length;
      const after = (overshoot * (0.3 + this.random())) / length;
      const bow = (this.random() - 0.5) * Math.min(3, length * 0.03);
      const middle: Point = [
        (x1 + x2) / 2 - (dy / length) * bow,
        (y1 + y2) / 2 + (dx / length) * bow,
      ];
      this.curve(
        [[x1 - dx * before, y1 - dy * before], middle, [x2 + dx * after, y2 + dy * after]],
        stroke,
      );
    }
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke?: Stroke) {
    this.lines(
      [
        [x1, y1],
        [x2, y2],
      ],
      stroke,
      0.6,
    );
  }

  polygon(points: readonly Point[], stroke?: Stroke) {
    this.lines([...points, points[0]], stroke);
  }

  ellipse(x: number, y: number, rx: number, ry: number, stroke?: Stroke) {
    this.loop(ellipse(x, y, rx, ry, 0, this.random() * 6.28), stroke);
  }

  circle(x: number, y: number, radius: number, stroke?: Stroke) {
    this.ellipse(x, y, radius, radius, stroke);
  }

  /** A part of an ellipse. Angles are in radians, clockwise from the right. */
  arc(x: number, y: number, rx: number, ry: number, from: number, to: number, stroke?: Stroke) {
    const steps = Math.max(3, Math.ceil(Math.abs(to - from) / 0.45));
    const points = Array.from({ length: steps + 1 }, (_, i): Point => {
      const angle = from + ((to - from) * i) / steps;
      return [x + rx * Math.cos(angle), y + ry * Math.sin(angle)];
    });
    this.curve(points, stroke);
  }

  /** A rectangle with rounded corners in one stroke. */
  box(x: number, y: number, width: number, height: number, radius = 5, stroke?: Stroke) {
    this.loop(roundedBox(x, y, width, height, radius), stroke);
  }

  dot(x: number, y: number, radius = 1.8, colour = this.colours.ink) {
    const outline = spline(ellipse(x, y, radius, radius * 1.08, 0, this.random() * 6), true);
    const points = resample(outline, 1).map(([px, py], i): Point => {
      const push = 1 + noise(this.nextSeed(), i * 0.6) * 0.05;
      return [x + (px - x) * push, y + (py - y) * push];
    });
    this.coverPolygon(points, colour);
  }

  /** The stroke itself: its width follows the pressure of the hand, and its ends are thinner. */
  private ink(samples: readonly Point[], stroke: Stroke = {}) {
    const count = samples.length;
    if (count < 2) return;
    const { width = DEFAULT_WIDTH, colour, wobble = 0.9 } = stroke;
    const seed = this.nextSeed();
    const length = (count - 1) * STEP;
    const [taperStart, taperEnd] = stroke.taper ?? [
      Math.min(7, length / 3),
      Math.min(13, length / 2.4),
    ];
    const drift = Math.min(1, length / 26) * wobble;

    const left: Point[] = [];
    const right: Point[] = [];
    for (let i = 0; i < count; i++) {
      const [nx, ny] = normalAt(samples, i);
      const place = i * STEP;
      const offset = drift * (noise(seed, place / 34) * 1.1 + noise(seed + 1, place / 11) * 0.28);
      const pressure = 0.78 + 0.26 * noise(seed + 2, place / 46) + 0.1 * noise(seed + 3, place / 9);
      const fromStart = 0.45 + 0.55 * Math.min(1, place / taperStart || 1);
      const fromEnd = 0.22 + 0.78 * Math.min(1, (length - place) / taperEnd || 0);
      const half = (width / 2) * pressure * Math.min(fromStart, fromEnd);
      const x = samples[i][0] + nx * offset;
      const y = samples[i][1] + ny * offset;
      left.push([x + nx * half, y + ny * half]);
      right.push([x - nx * half, y - ny * half]);
    }
    this.coverPolygon([...left, ...right.reverse()], colour ?? this.colours.ink);
  }

  // --- areas -------------------------------------------------------------------------------------

  /** Covers an area with the colour of the page, so that lines behind it disappear. */
  cover(points: readonly Point[], colour = this.colours.page) {
    this.coverPolygon(spline(points, true), colour);
  }

  /** The same for a shape with straight sides. */
  coverPolygon(points: readonly Point[], colour = this.colours.page) {
    const { context } = this;
    context.fillStyle = colour;
    context.beginPath();
    for (const [x, y] of points) context.lineTo(x, y);
    context.closePath();
    context.fill();
  }

  /**
   * A piece of coloured paper, cut with scissors: its edges are straight pieces, and it does not
   * quite match the lines.
   */
  paper(points: readonly Point[], colour: string, { cut = 15, shift = [2.5, 2] }: Cut = {}) {
    const outline = resample(spline(points, true), 2);
    const step = Math.max(1, Math.round(cut / 2));
    const seed = this.nextPaperSeed();
    const corners: Point[] = [];
    for (let i = 0; i < outline.length; i += step) {
      const [x, y] = outline[i];
      corners.push([x + shift[0] + noise(seed, i) * 0.9, y + shift[1] + noise(seed + 1, i) * 0.9]);
    }
    this.coverPolygon(corners, colour);
  }

  /** A piece of paper with exactly these corners. */
  paperPolygon(points: readonly Point[], colour: string, shift: Point = [2.5, 2]) {
    const seed = this.nextPaperSeed();
    const corners = points.map(([x, y], i): Point => [
      x + shift[0] + noise(seed, i * 3.7) * 1.1,
      y + shift[1] + noise(seed + 1, i * 3.7) * 1.1,
    ]);
    this.coverPolygon(corners, colour);
  }

  /** Parallel lines across an area. They stop a little before its edge. */
  hatch(
    points: readonly Point[],
    { angle = -0.9, gap = 5, stroke = { width: 1.4 }, loose = 2.5 }: Hatching = {},
  ) {
    // In turned coordinates, the lines are horizontal.
    const turned = points.map(point => turn(point, -angle));
    const rows = turned.map(([, y]) => y);
    const bottom = Math.max(...rows);
    for (let y = Math.ceil(Math.min(...rows) / gap) * gap; y < bottom; y += gap) {
      const row = y + (this.random() - 0.5) * gap * 0.35;
      const crossings = findCrossings(turned, row);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const from = crossings[i] + this.random() * loose;
        const to = crossings[i + 1] - this.random() * loose;
        if (to - from < 2) continue;
        const slant = (this.random() - 0.5) * 1.2;
        this.curve([turn([from, row - slant], angle), turn([to, row + slant], angle)], stroke);
      }
    }
  }

  // --- lettering ---------------------------------------------------------------------------------

  /** Writes a line of text. */
  write(
    text: string,
    x: number,
    y: number,
    { size = 8, align = 'left', width = 1.7, colour = this.colours.ink }: Lettering = {},
  ) {
    const scale = size / X_HEIGHT;
    const total = this.measure(text, size);
    let cursor = { left: x, center: x - total / 2, right: x - total }[align];
    for (const letter of text) {
      const hop = (this.random() - 0.5) * size * 0.1;
      for (const stroke of GLYPHS[letter] ?? []) {
        const points = stroke.map(([px, py]): Point => [
          cursor + (px - py * SLANT) * scale,
          y + py * scale + hop,
        ]);
        if (points.length === 1) this.dot(...points[0], width * 0.72, colour);
        else this.curve(points, { width, colour, wobble: 0.35, taper: [2, 3] });
      }
      cursor += (ADVANCE[letter] ?? DEFAULT_ADVANCE) * scale;
    }
  }

  measure(text: string, size = 8): number {
    const advances = [...text].map(letter => ADVANCE[letter] ?? DEFAULT_ADVANCE);
    return advances.reduce((sum, advance) => sum + advance, 0) * (size / X_HEIGHT);
  }

  // --- chance ------------------------------------------------------------------------------------

  /** A number from 0 to 1 that is the same in every frame. */
  random(): number {
    return hash(this.seed + ++this.count * 977);
  }

  private nextSeed(): number {
    return this.nextPaperSeed() + this.variant * 50021;
  }

  /** The paper stays the same when the lines are drawn again. */
  private nextPaperSeed(): number {
    return this.seed + ++this.count * 131;
  }
}

function turn([x, y]: Point, angle: number): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - y * sin, x * sin + y * cos];
}

/** Where a horizontal line crosses the edge of a shape, from left to right. */
function findCrossings(points: readonly Point[], row: number): number[] {
  const crossings = points.flatMap(([x1, y1], i) => {
    const [x2, y2] = points[(i + 1) % points.length];
    const isCrossed = y1 <= row !== y2 <= row;
    return isCrossed ? [x1 + ((row - y1) / (y2 - y1)) * (x2 - x1)] : [];
  });
  return crossings.sort((a, b) => a - b);
}
