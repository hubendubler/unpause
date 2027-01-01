import { animate } from '../../src/ui/render-loop';
import { Drawing } from '../drawing/drawing';
import type { Pen } from '../drawing/pen';
import { type Point, shape } from '../drawing/shapes';
import { bar } from '../figures/pause-pair';

/** The derived values, and the parts of the page that show them. */
const ROWS = [
  ['totals', 'distance and times'],
  ['marks', 'map'],
  ['changed', 'Save button'],
] as const;

export type BellName = (typeof ROWS)[number][number];

/** A bell rings for this many seconds. */
const RINGING = 1.5;

/** A rope rings all bells that are connected to it, like in an old manor house. */
export class BellsDrawing extends Drawing {
  /** Seconds. */
  private now = 0;
  private pulledAt = -Infinity;
  private readonly rungAt = new Map<BellName, number>();
  private isRinging = false;

  pull() {
    this.pulledAt = this.now;
    this.run();
  }

  /** The bells on the left ring first, and then the ones on the right. */
  ring(name: BellName) {
    const row = ROWS.findIndex(names => (names as readonly string[]).includes(name));
    const delay = name === ROWS[row][0] ? 0.12 : 0.54;
    this.rungAt.set(name, this.now + delay + row * 0.05);
    this.run();
  }

  /** Lets the time pass until all bells are quiet. */
  private run() {
    if (this.isRinging) return;
    this.isRinging = true;
    let last: number | null = null;
    animate(milliseconds => {
      this.now += last === null ? 0 : Math.min(0.1, (milliseconds - last) / 1000);
      last = milliseconds;
      this.repaint();
      const latest = Math.max(this.pulledAt, ...this.rungAt.values());
      this.isRinging = this.now - latest < RINGING + 0.1;
      return this.isRinging;
    });
  }

  // --- drawing -----------------------------------------------------------------------------------

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    return width < 560 ? 236 : 262;
  }

  /** The places of the rope and of the two columns with bells. */
  private get columns() {
    return this.isNarrow ? [34, 102, 226] : [74, 270, 560];
  }

  private rowY(row: number) {
    return this.isNarrow ? 54 + row * 70 : 58 + row * 78;
  }

  protected draw(pen: Pen, time: number) {
    const [rope, left, right] = this.columns;
    this.drawWires(pen);
    this.drawRope(pen, rope, time);
    ROWS.forEach(([value, part], row) => {
      this.drawBell(pen, [left, this.rowY(row)], value);
      this.drawBell(pen, [right, this.rowY(row)], part);
    });
  }

  private drawWires(pen: Pen) {
    const [rope, left, right] = this.columns;
    pen.begin('wires');
    for (let row = 0; row < ROWS.length; row++) {
      const y = this.rowY(row) - 26;
      const fromRope: Point[] = [
        [rope, 20],
        [rope + 12, 12],
        [rope + 26, 20],
        [rope + 30, y - 6],
        [rope + 38, y],
        [rope + 38, y],
        [left - 6, y - 1],
      ];
      pen.curve(fromRope, { width: 1.5 });
      const toPart: Point[] = [
        [left + 6, y - 1],
        [(left + right) / 2, y + 3],
        [right - 6, y - 1],
      ];
      pen.curve(toPart, { width: 1.5 });
    }
  }

  /** One of the figures in pyjamas pulls the rope, because the rope is the list of pauses. */
  private drawRope(pen: Pen, x: number, time: number) {
    const progress = Math.min(1, (this.now - this.pulledAt) / 0.5);
    const pull = Math.max(0, Math.sin(progress * Math.PI)) * 22;
    const isPulled = pull > 2;
    const end = 116 + pull;
    pen.begin('rope');
    pen.circle(x, 16, 7, { width: 2 });
    pen.line(x, 22, x, end, { width: 3 });
    const figure = () =>
      bar(pen, {
        hasCap: true,
        mood: isPulled ? 'happy' : 'asleep',
        leftArm: [5, -26],
        rightArm: [-6, -26],
        lean: Math.sin(time * 1.3) * 0.05,
        step: isPulled ? 0.8 : 0,
      });
    pen.at(x + 1, end + 50, figure, { scale: 1.1 });
    pen.write('pauses', x, end + 78, { size: this.isNarrow ? 7 : 9, align: 'center', width: 2 });
  }

  private drawBell(pen: Pen, [x, y]: Point, name: BellName) {
    const { isNarrow } = this;
    const age = this.now - (this.rungAt.get(name) ?? -Infinity);
    const isRinging = age > 0 && age < RINGING;
    const angle = isRinging ? Math.sin(age * 24) * 0.42 * (1 - age / RINGING) : 0;
    pen.begin(name);
    pen.at(x, y, () => {
      const hook = shape('-7,-30 0,-33 6,-28 1,-24');
      pen.curve(hook, { width: 2.2 });
      pen.at(0, -26, () => drawBell(pen, isRinging), { angle });
      if (isRinging && age < 0.9) drawSound(pen);
    });
    const text = isNarrow && name === 'distance and times' ? 'distance' : name;
    const lettering = { size: isNarrow ? 6.6 : 8.6, width: isRinging ? 2.3 : 1.7 };
    pen.write(text, x + (isNarrow ? 30 : 34), y - 5, lettering);
  }
}

/** The bell hangs from the origin. */
function drawBell(pen: Pen, isRinging: boolean) {
  const { yellow, grey } = pen.colours;
  const bell = shape('-3,2 3,2 8,8 10,18 15,25 0,27 -15,25 -10,18 -8,8');
  pen.dot(0, 29, 3);
  pen.cover(bell);
  pen.paper(bell, isRinging ? yellow : grey, { cut: 7, shift: [1.2, 0.8] });
  pen.loop(bell, { width: 2.2 });
}

/** Two arcs on both sides. */
function drawSound(pen: Pen) {
  for (const side of [0, Math.PI]) {
    pen.arc(0, -12, 20, 18, side - 0.5, side + 0.5, { width: 1.8 });
    pen.arc(0, -12, 25.5, 23, side - 0.45, side + 0.45, { width: 1.4 });
  }
}
