/**
 * Draws over the chart what the pointer is on: the time and speed, or a pause that a click would
 * add.
 */

import type { OpenRide } from '../../engine/engine';
import { speed, speedUnit, when } from '../format';
import { clamp } from '../motion';
import type { Range } from '../store';
import { FONT, ROAD } from '../theme';
import { PAUSE_TOP } from './chart';
import type { Scale } from './scale';

export class Overlay {
  /** Where the times of the selected pause are, in pixels. Other labels keep clear of them. */
  occupied: Range[] = [];

  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly scale: Scale,
  ) {}

  /** Marks a second of the ride. The label shows its time together with the speed or a hint. */
  paintPointer(openRide: OpenRide, pointedSecond: number, hint?: string) {
    const { context, scale } = this;
    const second = Math.floor(clamp(pointedSecond, 0, openRide.length - 1));
    const x = scale.toX(second + 0.5);
    if (x < 0 || x > scale.width) return;

    context.fillStyle = 'rgba(255,255,255,.75)';
    context.fillRect(Math.round(x), PAUSE_TOP, 1, scale.chartBottom - PAUSE_TOP);
    const metresPerSecond = openRide.speed.levels[0][second];
    context.beginPath();
    context.arc(x, scale.toY(metresPerSecond), 4.5, 0, 7);
    context.fillStyle = '#fff';
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = ROAD;
    context.stroke();

    const time = when(openRide, openRide.t0 + second);
    this.paintLabel(`${time}   ${hint ?? `${speed(metresPerSecond)} ${speedUnit()}`}`, x);
  }

  /** Outlines a pause that could be added. */
  paintSuggestion({ from, to }: Range, label: string) {
    const { context, scale } = this;
    const height = scale.chartBottom - PAUSE_TOP;
    const left = Math.max(-4, scale.toX(from));
    const width = Math.max(3, Math.min(scale.width + 4, scale.toX(to)) - left);
    const isNarrow = width < 9;
    context.fillStyle = `rgba(255,255,255,${isNarrow ? 0.6 : 0.13})`;
    context.fillRect(left, PAUSE_TOP, width, height);
    context.strokeStyle = '#fff';
    if (!isNarrow) {
      context.lineCap = 'butt';
      context.lineWidth = 1.5;
      context.setLineDash([5, 4]);
      context.strokeRect(left + 0.75, PAUSE_TOP + 0.75, width - 1.5, height - 1.5);
      context.setLineDash([]);
    }
    const centre = left + width / 2;
    if (width >= 34) this.paintPlus(centre, PAUSE_TOP + height / 2);
    this.paintLabel(label, centre);
  }

  private paintPlus(x: number, y: number) {
    const { context } = this;
    context.lineCap = 'round';
    context.lineWidth = 2.5;
    context.beginPath();
    context.moveTo(x - 8, y);
    context.lineTo(x + 8, y);
    context.moveTo(x, y - 8);
    context.lineTo(x, y + 8);
    context.stroke();
  }

  /** Writes a label above the chart, as close to `x` as possible. */
  paintLabel(text: string, x: number) {
    const { context, scale } = this;
    context.font = `600 14px ${FONT}`;
    const halfWidth = context.measureText(text).width / 2 + 10;
    const first = halfWidth + 6;
    const last = scale.width - halfWidth - 6;
    const isFree = (centre: number) =>
      centre >= first &&
      centre <= last &&
      this.occupied.every(
        ({ from, to }) => centre + halfWidth < from - 3 || centre - halfWidth > to + 3,
      );
    const besideOccupied = this.occupied.flatMap(({ from, to }) => [
      from - halfWidth - 4,
      to + halfWidth + 4,
    ]);
    const [closest = clamp(x, first, last)] = [x, first, last, ...besideOccupied]
      .filter(isFree)
      .sort((a, b) => Math.abs(a - x) - Math.abs(b - x));

    context.fillStyle = '#101112';
    context.beginPath();
    context.roundRect(closest - halfWidth, 3, halfWidth * 2, 26, 6);
    context.fill();
    context.fillStyle = '#fff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, closest, 16.5);
  }
}
