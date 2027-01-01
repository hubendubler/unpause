import { mix } from '../../src/ui/motion';
import { animate } from '../../src/ui/render-loop';
import { Drawing } from '../drawing/drawing';
import { noise } from '../drawing/noise';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { ellipse, type Point, rectangle, shape } from '../drawing/shapes';
import { shadow } from '../figures/scenery';

/** A list with one pause. Nobody ever writes on it again. */
export interface Sheet {
  readonly id: number;
  /** The pause, as shares of the width. */
  readonly from: number;
  readonly to: number;
}

interface Place {
  x: number;
  y: number;
  angle: number;
}

const SHEET_WIDTH = 112;
const SHEET_HEIGHT = 74;
/** A pile never gets higher than this. */
const MAX_PILE = 14;
const SHEET_THICKNESS = 5.5;

/** Old lists lie on the left, the current one stands in the middle, and undone ones are on the right. */
export class SheetsDrawing extends Drawing {
  private sheets: readonly Sheet[] = [];
  /** Index of the current sheet. */
  private current = 0;
  /** Where the sheets are while they slide. Null if all of them have reached their goal. */
  private places: Place[] | null = null;

  show(sheets: readonly Sheet[], current: number) {
    const isNew = !this.sheets.length;
    const above: Place = { x: this.width / 2, y: -40, angle: 0.3 };
    const isSliding = this.places !== null;
    const places = sheets.map(({ id }) => this.findPlace(id) ?? above);
    this.sheets = sheets;
    this.current = current;
    this.places = isNew || isPaused.peek() ? null : places;
    this.repaint();
    if (!isSliding) animate(() => this.slide());
  }

  /** Moves the sheets a little closer to their goals. Returns false when all have arrived. */
  private slide(): boolean {
    if (!this.places) return false;
    let farthest = 0;
    this.places = this.places.map((place, i) => {
      const goal = this.findGoal(i);
      const x = mix(place.x, goal.x, 0.24);
      const y = mix(place.y, goal.y, 0.24);
      farthest = Math.max(farthest, Math.hypot(goal.x - x, goal.y - y));
      return { x, y, angle: mix(place.angle, goal.angle, 0.24) };
    });
    if (farthest < 0.4) this.places = null;
    this.repaint();
    return this.places !== null;
  }

  private findPlace(id: number): Place | null {
    const index = this.sheets.findIndex(sheet => sheet.id === id);
    if (index < 0) return null;
    return this.places?.[index] ?? this.findGoal(index);
  }

  private findGoal(index: number): Place {
    const { width, height, scale, sheets, current } = this;
    const ground = height - 30;
    if (index === current) return { x: width / 2, y: ground - 34 * scale, angle: -0.03 };
    const { id } = sheets[index];
    const isOld = index < current;
    const level = isOld ? index - Math.max(0, current - MAX_PILE) : sheets.length - 1 - index;
    return {
      x: width * (isOld ? 0.17 : 0.83) + noise(3, id * 1.7) * 7,
      y: ground - clampLevel(level) * SHEET_THICKNESS * scale,
      angle: noise(5, id * 1.3) * 0.07,
    };
  }

  // --- drawing -----------------------------------------------------------------------------------

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    return width < 560 ? 186 : 200;
  }

  private get scale() {
    return this.isNarrow ? 0.84 : 1.14;
  }

  protected draw(pen: Pen, time: number) {
    const { width, height, scale, sheets, current } = this;
    const ground = height - 26;
    this.drawTable(pen, ground);
    drawStand(pen, width / 2, ground, scale);
    const old = sheets.slice(0, current);
    const undone = sheets.slice(current + 1).reverse();
    for (const sheet of [...old, ...undone]) this.drawSheet(pen, sheet, false);
    if (sheets[current]) this.drawSheet(pen, sheets[current], true);

    const pile = Math.min(MAX_PILE, old.length);
    const top = pile ? ground - 4 - (pile * SHEET_THICKNESS + 3) * scale : ground;
    pen.begin('cat');
    pen.at(width * 0.17, top, () => drawCat(pen, time), { scale: scale * 0.94 });
  }

  private drawTable(pen: Pen, y: number) {
    const { width, scale, isNarrow } = this;
    pen.begin('table');
    pen.line(2, y + 2, width - 2, y + 2, { width: 2.4 });
    const places: [name: string, share: number][] = [
      ['undo', 0.17],
      ['now', 0.5],
      ['redo', 0.83],
    ];
    for (const [name, share] of places) {
      const lettering = { size: isNarrow ? 7 : 9, align: 'center', width: 2 } as const;
      pen.write(name, width * share, y + 21, lettering);
      shadow(pen, width * share, y + 1, SHEET_WIDTH * scale * 0.8);
    }
  }

  /** On a pile, the sheets lie flat. The current one stands. */
  private drawSheet(pen: Pen, sheet: Sheet, isStanding: boolean) {
    const { x, y, angle } = this.findPlace(sheet.id)!;
    pen.begin(`sheet ${sheet.id}`);
    const draw = () => (isStanding ? drawStandingSheet(pen, sheet) : drawFlatSheet(pen));
    pen.at(x, y, draw, { angle, scale: this.scale });
  }
}

const clampLevel = (level: number) => Math.max(0, Math.min(MAX_PILE - 1, level));

function drawStand(pen: Pen, centre: number, ground: number, scale: number) {
  for (const side of [-1, 1]) {
    const foot = centre + side * 34 * scale;
    pen.line(foot, ground, centre + side * 22 * scale, ground - 40 * scale, { width: 2.6 });
  }
  const shelf = ground - 34 * scale;
  pen.line(centre - 40 * scale, shelf, centre + 40 * scale, shelf, { width: 3 });
}

function drawFlatSheet(pen: Pen) {
  const page = shape('-46,-7 52,-7 60,1 -56,1');
  pen.coverPolygon(page);
  pen.polygon(page, { width: 1.5 });
}

/** A curve with a pause, and the number of the list. */
function drawStandingSheet(pen: Pen, { id, from, to }: Sheet) {
  const { grey, yellow } = pen.colours;
  const half = SHEET_WIDTH / 2;
  const top = -SHEET_HEIGHT;
  const page = rectangle(-half, top, half, 0);
  pen.paperPolygon(page, grey, [3, 3]);
  pen.coverPolygon(page);
  pen.polygon(page, { width: 2.2 });
  const toX = (share: number) => mix(-half + 5, half - 5, share);
  const curve = Array.from({ length: 19 }, (_, i): Point => [
    toX(i / 18),
    top + 34 - noise(21, i * 0.7) * 8,
  ]);
  pen.coverPolygon([[toX(0), -8], ...curve, [toX(1), -8]], yellow);
  pen.curve(curve, { width: 1.6 });
  const pause = rectangle(toX(from), top + 14, toX(to), -8);
  pen.coverPolygon(pause);
  pen.hatch(pause, { angle: -0.95, gap: 6, stroke: { width: 1.5 }, loose: 0.6 });
  pen.polygon(pause, { width: 1.6 });
  pen.write(`list ${id}`, -half + 6, top + 11, { size: 5.6, width: 1.4 });
}

/** A cat that sleeps on the pile. */
function drawCat(pen: Pen, time: number) {
  const breath = Math.sin(time * 1.7) * 0.9;
  const tip = Math.sin(time * 2.1) * 5;
  const tail: Point[] = [
    [30, -7],
    [44, -5],
    [50, -13 - tip * 0.5],
    [44, -20 - tip],
  ];
  pen.curve(tail, { width: 5.4, wobble: 0.4 });
  const body: Point[] = [
    [-30, 0],
    [-34, -11],
    [-22, -23 - breath],
    [2, -27 - breath],
    [24, -22 - breath],
    [35, -9],
    [32, 0],
  ];
  pen.cover(body);
  pen.paper(body, pen.colours.grey, { shift: [1.6, 1], cut: 13 });
  pen.loop(body, { width: 2.3 });
  for (const x of [2, 10, 18]) {
    const stripe: Point[] = [
      [x, -25 - breath],
      [x + 3, -18],
      [x + 2, -13],
    ];
    pen.curve(stripe, { width: 2.2 });
  }

  const head = ellipse(-27, -12, 13, 11);
  pen.cover(head);
  for (const ear of ['-39,-19 -38,-28 -30,-21', '-25,-19 -20,-28 -16,-21']) {
    pen.curve(shape(ear), { width: 2.2 });
  }
  pen.loop(head, { width: 2.3 });
  for (const x of [-32, -23]) pen.arc(x, -13, 3, 2, 0.2, 2.9, { width: 1.6, wobble: 0.1 });
  const mouth = shape('-29.5,-8.6 -27.6,-7.2 -25.6,-8.6');
  pen.curve(mouth, { width: 1.5, wobble: 0.1 });
  for (const side of [-1, 1]) {
    for (const lift of [-1, 1.6]) {
      const whisker = [side * 7, -8 + lift * 0.6, side * 17, -9 + lift * 2];
      pen.line(-27.5 + whisker[0], whisker[1], -27.5 + whisker[2], whisker[3], { width: 1 });
    }
  }
}
