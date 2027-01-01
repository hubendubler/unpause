import { Drawing } from '../drawing/drawing';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { type Point, rectangle } from '../drawing/shapes';
import { bikeComputer, PAUSE_BUTTON, pointingHand } from '../figures/bike-computer';
import { shadow } from '../figures/scenery';

/** The sheet with the table that lies on the drawing. The sizes are also in the style sheet. */
const ROW_HEIGHT = 27;
const HEADER_HEIGHT = 30;
export const ROW_COUNT = 11;
const SHEET_HEIGHT = HEADER_HEIGHT + ROW_COUNT * ROW_HEIGHT;

/** Number of pictures until the next row. There are ten pictures per second. */
const PICTURES_PER_ROW = 9;
/** How close the finger is to the button while it goes back, picture by picture. */
const WAY_OF_THE_FINGER = [0, 0.45, 1, 1, 1];

interface State {
  canPress: boolean;
  isPaused: boolean;
  isRepaired: boolean;
  isWriting: boolean;
  /** In m/s. */
  speed: number;
}

/** A bike computer that writes rows on a sheet of paper, and a finger that presses its button. */
export class RecorderDrawing extends Drawing {
  override readonly startShare = 0.8;
  state: State = { canPress: true, isPaused: false, isRepaired: false, isWriting: true, speed: 0 };
  onRowDue = () => {};
  /** The reader has pressed the button on the drawing, or the finger has done it by itself. */
  onPress = () => {};
  /** Pictures since the last row. */
  private sinceRow = 0;
  /** How many pictures the finger still needs for going back. */
  private pressing = 0;
  /** How many pictures it takes until the finger presses by itself. */
  private waiting = 0;

  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    canvas.addEventListener('pointermove', event => {
      canvas.style.cursor = this.canPressAt(event) ? 'pointer' : '';
    });
    canvas.addEventListener('click', event => {
      if (this.canPressAt(event)) this.onPress();
    });
  }

  private canPressAt({ offsetX, offsetY }: MouseEvent) {
    const isOnComputer = this.isNarrow
      ? offsetY > this.height - 168 && offsetX < 190
      : offsetX < 222;
    return this.state.canPress && isOnComputer;
  }

  /** Lets the finger press the button after some rows, unless the reader does it first. */
  pressAfter(rows: number) {
    this.waiting = (rows + 0.4) * PICTURES_PER_ROW;
  }

  /** Moves the finger to the button. */
  press() {
    this.waiting = 0;
    if (isPaused.peek()) return;
    this.pressing = WAY_OF_THE_FINGER.length - 1;
    this.repaint();
  }

  protected override onTick() {
    if (this.pressing > 0) this.pressing--;
    if (this.waiting > 0 && --this.waiting <= 0) this.onPress();
    if (!this.state.isWriting || ++this.sinceRow < PICTURES_PER_ROW) return;
    this.sinceRow = 0;
    this.onRowDue();
  }

  // --- drawing -----------------------------------------------------------------------------------

  private get isNarrow() {
    return this.width < 640;
  }

  protected heightFor(width: number) {
    return SHEET_HEIGHT + (width < 640 ? 202 : 52);
  }

  protected draw(pen: Pen, time: number) {
    const { width, height, isNarrow } = this;
    const left = isNarrow ? 3 : 232;
    const bottom = SHEET_HEIGHT + 20;
    drawSheet(pen, left, 8, width - 6, bottom);

    const scale = isNarrow ? 0.92 : 1.2;
    const origin: Point = isNarrow ? [98, height - 5] : [126, height - 7];
    const tip = this.pencilTip(left, bottom, time);
    pen.begin('computer');
    pen.at(
      ...origin,
      () => {
        shadow(pen, 4, 1, 96);
        this.drawComputer(pen, [(tip[0] - origin[0]) / scale, (tip[1] - origin[1]) / scale], time);
        this.drawFinger(pen, time);
      },
      { scale },
    );
  }

  /** The hand writes at the beginning of the last row, and rests next to the sheet. */
  private pencilTip(left: number, bottom: number, time: number): Point {
    const { state, sinceRow, isNarrow } = this;
    if (state.isWriting && sinceRow < 6) {
      const x = left + 7 + sinceRow * 2 + Math.sin(time * 40) * 2;
      return [x, bottom - 20 + Math.sin(time * 55) * 2.4];
    }
    return isNarrow ? [left + 128, bottom + 34] : [left - 22, bottom - 2];
  }

  private drawComputer(pen: Pen, pencilTip: Point, time: number) {
    const { speed, isPaused, isRepaired } = this.state;
    bikeComputer(pen, {
      speed: (speed * 3.6).toFixed(1),
      isPaused,
      mood: isRepaired ? 'happy' : 'awake',
      pencilTip,
      pencilAngle: this.isNarrow ? 2.7 : 0.9,
      leftHand: [-66, -94 + Math.sin(time * 2) * 4],
      isPressed: this.closeness === 1,
    });
  }

  private drawFinger(pen: Pen, time: number) {
    const away = (1 - this.closeness) * (1 + Math.sin(time * 2.6) * 0.16);
    const depth = this.closeness === 1 ? 1 : 0;
    const [x, y] = PAUSE_BUTTON;
    pen.begin('finger');
    const angle = -0.3;
    pen.at(x - 4 - away * 15, y + depth + away * 7, () => pointingHand(pen), { angle });
  }

  /** 1 if the finger touches the button, 0 if it is as far away as usual. */
  private get closeness() {
    return WAY_OF_THE_FINGER[this.pressing];
  }
}

/** The paper comes from a roll at the bottom. */
function drawSheet(pen: Pen, left: number, top: number, right: number, bottom: number) {
  pen.begin('sheet');
  const sheet: Point[] = [
    [left, top],
    [right, top + 1],
    [right - 1, bottom],
    [left + 1, bottom + 1],
  ];
  pen.paperPolygon(sheet, pen.colours.grey, [5, 5]);
  pen.coverPolygon(sheet);
  pen.line(left, top, left + 1, bottom, { width: 2.2 });
  pen.line(right, top, right - 1, bottom, { width: 2.2 });
  const teeth = Math.round((right - left) / 13);
  const tornEdge = Array.from({ length: teeth + 1 }, (_, i): Point => [
    left + ((right - left) * i) / teeth,
    top + (i % 2 ? 4.5 : 0),
  ]);
  pen.lines(tornEdge, { width: 1.6 }, 0.2);

  const thickness = 13;
  pen.coverPolygon(rectangle(left - 2, bottom, right + 2, bottom + thickness));
  pen.box(left - 2, bottom - 1, right - left + 4, thickness, 6, { width: 2.2 });
  const shade = rectangle(left + 30, bottom + 5, right - 6, bottom + 10);
  pen.hatch(shade, { angle: 0, gap: 3.4, stroke: { width: 1 } });
}
