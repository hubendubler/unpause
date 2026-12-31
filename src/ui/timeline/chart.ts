/** Draws the speed curve of the timeline with the pauses, the stops and the axes. */

import type { OpenRide } from '../../engine/engine';
import { restoredDistance } from '../../engine/live';
import { createCurve } from '../curve';
import { clock, dayMark, reach, short, speedScale, speedUnit } from '../format';
import { clamp } from '../motion';
import { restoredRanges, type ShownPause, shownPauses } from '../stage';
import { type Range, selected, stops } from '../store';
import { FONT, ROAD, YELLOW } from '../theme';
import { view } from '../view';
import { HEADER_HEIGHT, type Scale } from './scale';

export const RIDING = '#5b5f63';
const CURVE = '#e4e5e5';
const RESTORED_CURVE = '#ffe08a';
const AXIS_TEXT = '#b9bbbd';

const DAY = 86400;
/** Possible distances between two labels of the time axis, in seconds. */
const TIME_STEPS = [
  1,
  2,
  5,
  10,
  15,
  30,
  60,
  120,
  300,
  600,
  900,
  1800,
  3600,
  7200,
  10800,
  21600,
  43200,
  DAY,
];

/** Pauses begin a little above the chart. */
export const PAUSE_TOP = HEADER_HEIGHT - 8;
/** Narrower pauses are drawn as a plain bar, without stripes. In pixels. */
const NARROW_PAUSE = 7;
const STRIPE_DISTANCE = 13;

/** A horizontal line for a round speed. */
interface SpeedLine {
  y: number;
  label: string;
}

export class Chart {
  private stripes: CanvasPattern | null = null;
  /**
   * The second at which the stripes of a pause begin. They stay in place while its ends are moved.
   */
  private readonly stripeOrigins = new Map<string, number>();
  private paintedRide: OpenRide | null = null;

  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly scale: Scale,
  ) {}

  /** Has to be called when the size of the canvas has changed. */
  resize() {
    this.stripes = createStripes(this.context, this.scale.pixelRatio);
  }

  paint(openRide: OpenRide) {
    if (openRide !== this.paintedRide) {
      this.paintedRide = openRide;
      this.stripeOrigins.clear();
    }
    const { pixelRatio } = this.scale;
    const speedLines = this.createSpeedLines();
    this.context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    this.paintBackground(speedLines);
    this.paintCurve(openRide);
    this.paintRestored(openRide);
    this.paintPauses();
    this.labelPauses();
    this.paintStops(openRide);
    this.labelRestored(openRide);
    this.labelSpeedLines(speedLines);
    this.paintTimeAxis(openRide);
  }

  // --- speed -------------------------------------------------------------------------------------

  /**
   * Creates a line for every 10 km/h, or fewer if their labels would be too close to each other.
   */
  private createSpeedLines(): SpeedLine[] {
    const { scale } = this;
    const metresPerSecond = 1 / speedScale();
    const hasSpace = (step: number) => step * metresPerSecond * scale.speedScale >= 21;
    const step = [10, 20, 50].find(hasSpace) ?? 100;
    const lines: SpeedLine[] = [];
    for (let speed = step; speed * metresPerSecond < scale.topSpeed * 0.98; speed += step) {
      const y = Math.round(scale.toY(speed * metresPerSecond)) + 0.5;
      lines.push({ y, label: String(speed) });
    }
    return lines;
  }

  private paintBackground(speedLines: SpeedLine[]) {
    const { context, scale } = this;
    context.globalAlpha = 1;
    context.fillStyle = ROAD;
    context.fillRect(0, 0, scale.width, scale.height);
    context.fillStyle = 'rgba(255,255,255,.09)';
    for (const { y } of speedLines) context.fillRect(0, y - 0.5, scale.width, 1);
  }

  private labelSpeedLines(speedLines: SpeedLine[]) {
    const { context } = this;
    context.font = `500 13px ${FONT}`;
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    speedLines.forEach(({ y, label }, i) => {
      const isTopLine = i === speedLines.length - 1;
      const text = isTopLine ? `${label} ${speedUnit()}` : label;
      this.outlinedText(text, 12, y - 10, '#d3d5d6', ROAD, 3.5);
    });
  }

  private paintCurve({ speed }: OpenRide) {
    const { context, scale } = this;
    const { line, area } = createCurve(speed.levels, view.from, view.to, scale.toX, scale.toY);
    context.lineJoin = 'bevel';
    context.fillStyle = RIDING;
    context.fill(area);
    context.strokeStyle = CURVE;
    context.lineWidth = 1.5;
    context.stroke(line);
  }

  /** Paints the curve yellow where the ride was paused in the recording and is not any more. */
  private paintRestored({ speed }: OpenRide) {
    const { context, scale } = this;
    const { toX, toY } = scale;
    const visible = restoredRanges().filter(range => this.isVisible(range));
    if (!visible.length) return;

    const clip = new Path2D();
    const areas = new Path2D();
    const lines = new Path2D();
    for (const { from, to } of visible) {
      const x = toX(from);
      clip.rect(x, 0, Math.max(1, toX(to) - x), scale.chartBottom);
      const first = Math.max(from, view.from);
      const last = Math.min(to, view.to);
      const { line, area } = createCurve(speed.levels, first, last, toX, toY);
      areas.addPath(area);
      lines.addPath(line);
    }
    context.save();
    context.clip(clip);
    context.fillStyle = YELLOW;
    context.fill(areas);
    context.strokeStyle = RESTORED_CURVE;
    context.stroke(lines);
    context.restore();
  }

  /** Writes how many kilometres came back, if the label fits. */
  private labelRestored(openRide: OpenRide) {
    const { context, scale } = this;
    const { chartBottom } = scale;
    if (chartBottom < HEADER_HEIGHT + 60) return;

    this.useLabelFont();
    const y = chartBottom - 20;
    for (const { from, to } of restoredRanges()) {
      const metres = restoredDistance(openRide, openRide.t0 + from, openRide.t0 + to);
      const { width, centre } = this.visiblePart(from, to);
      if (width < 58 || metres < 10) continue;
      const yellowHeight = this.lowestSpeed(openRide, centre - 26, centre + 26) * scale.speedScale;
      const isOnYellow = yellowHeight > chartBottom - y + 11;
      if (isOnYellow) {
        context.fillStyle = '#000';
        context.fillText(reach(metres), centre, y);
      } else {
        this.outlinedText(reach(metres), centre, y, '#fff', ROAD, 5);
      }
    }
  }

  /** The lowest speed between two places on the chart. */
  private lowestSpeed({ speed: { levels } }: OpenRide, fromX: number, toX: number): number {
    const from = this.scale.toSecond(fromX);
    const to = this.scale.toSecond(toX);
    const level = clamp(Math.floor(Math.log2((to - from) / 32)), 0, levels.length - 1);
    const secondsPerPoint = 2 ** level;
    const speeds = levels[level];
    const first = Math.max(0, Math.floor(from / secondsPerPoint));
    const last = Math.min(speeds.length - 1, to / secondsPerPoint);
    let lowest = Infinity;
    for (let i = first; i <= last; i++) lowest = Math.min(lowest, speeds[i]);
    return lowest;
  }

  // --- pauses and stops --------------------------------------------------------------------------

  /** Covers the pauses with stripes. The speed below stays visible, but only faintly. */
  private paintPauses() {
    const { context, scale } = this;
    const height = scale.chartBottom - PAUSE_TOP;
    for (const pause of shownPauses) {
      if (!this.isVisible(pause)) continue;
      const from = scale.toX(pause.from);
      const to = scale.toX(pause.to);
      context.globalAlpha = pause.opacity;
      if (to - from < NARROW_PAUSE) {
        context.fillStyle = '#a9acae';
        context.fillRect(from, PAUSE_TOP, Math.max(1.5, to - from), height);
        continue;
      }

      const left = Math.max(-4, from);
      const width = Math.min(scale.width + 4, to) - left;
      context.fillStyle = 'rgba(31,33,35,.8)';
      context.fillRect(left, PAUSE_TOP, width, height);
      context.globalAlpha = pause.opacity * 0.3;
      context.fillStyle = this.stripesFor(pause);
      context.fillRect(left, PAUSE_TOP, width, height);

      const edgeWidth = pause.id === selected.peek() ? 2 : 1;
      context.globalAlpha = pause.opacity;
      context.fillStyle = '#fff';
      context.fillRect(from, PAUSE_TOP, edgeWidth, height);
      context.fillRect(to - edgeWidth, PAUSE_TOP, edgeWidth, height);
    }
    context.globalAlpha = 1;
  }

  private stripesFor({ id, from }: ShownPause): CanvasPattern {
    const { pixelRatio, toX } = this.scale;
    if (!this.stripeOrigins.has(id)) this.stripeOrigins.set(id, from);
    const tileSize = Math.round(STRIPE_DISTANCE * pixelRatio) / pixelRatio;
    const offset = toX(this.stripeOrigins.get(id)!) % tileSize;
    this.stripes!.setTransform(new DOMMatrix([1 / pixelRatio, 0, 0, 1 / pixelRatio, offset, 0]));
    return this.stripes!;
  }

  /** Writes the length of every pause on it, if there is enough space. */
  private labelPauses() {
    const { context, scale } = this;
    this.useLabelFont();
    for (const { from, to, opacity } of shownPauses) {
      const { width, centre } = this.visiblePart(from, to);
      if (width < 52) continue;
      const length = short(to - from);
      const text = width > 104 ? `Paused ${length}` : length;
      context.globalAlpha = opacity;
      this.outlinedText(text, centre, scale.chartBottom - 20, '#fff', '#212325', 5);
    }
    context.globalAlpha = 1;
  }

  /** Marks long stops during which the timer was running with a line at the bottom. */
  private paintStops({ t0 }: OpenRide) {
    const { context, scale } = this;
    const { chartBottom, toX } = scale;
    this.useLabelFont();
    for (const { start, end } of stops.peek()) {
      const stop = { from: start - t0, to: end - t0 };
      const isPaused = shownPauses.some(
        pause => pause.opacity > 0.5 && pause.from < stop.to - 1 && pause.to > stop.from + 1,
      );
      if (isPaused || !this.isVisible(stop)) continue;
      const x = toX(stop.from);
      context.fillStyle = '#fff';
      context.fillRect(x, chartBottom - 5, Math.max(2, toX(stop.to) - x), 5);

      const { width, centre } = this.visiblePart(stop.from, stop.to);
      if (width <= 56) continue;
      const length = short(end - start);
      const text = width > 118 ? `Stopped ${length}` : length;
      this.outlinedText(text, centre, chartBottom - 22, '#fff', ROAD, 5);
    }
  }

  // --- time axis ---------------------------------------------------------------------------------

  private paintTimeAxis(openRide: OpenRide) {
    const { context, scale } = this;
    const { width, chartBottom } = scale;
    const { t0, localStart, length } = openRide;
    context.fillStyle = 'rgba(255,255,255,.22)';
    context.fillRect(0, chartBottom, width, 1);

    const pixelsPerSecond = width / (view.to - view.from);
    const hasSpace = (step: number) => step * pixelsPerSecond >= (step < 60 ? 88 : 72);
    const step = TIME_STEPS.find(hasSpace) ?? DAY;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `500 13px ${FONT}`;
    // The labels are at round local times.
    const first = Math.ceil((localStart + view.from) / step) * step;
    for (let localTime = first; localTime <= localStart + view.to; localTime += step) {
      const second = localTime - localStart;
      const x = scale.toX(second);
      const isDuringRide = second >= 0 && second <= length;
      if (!isDuringRide || x < 22 || x > width - 22) continue;

      context.fillStyle = 'rgba(255,255,255,.35)';
      context.fillRect(Math.round(x), chartBottom, 1, 5);
      const isMidnight = localTime % DAY === 0;
      const text = isMidnight
        ? dayMark(openRide, t0 + second)
        : clock(openRide, t0 + second, step < 60);
      context.fillStyle = isMidnight ? '#fff' : AXIS_TEXT;
      context.fillText(text, x, chartBottom + 17);
    }
  }

  // --- helpers -----------------------------------------------------------------------------------

  private isVisible({ from, to }: Range): boolean {
    return this.scale.toX(to) >= 0 && this.scale.toX(from) <= this.scale.width;
  }

  /** The width and the centre of the visible part of a range, in pixels. */
  private visiblePart(from: number, to: number): { width: number; centre: number } {
    const left = Math.max(this.scale.toX(from), 0);
    const right = Math.min(this.scale.toX(to), this.scale.width);
    return { width: right - left, centre: (left + right) / 2 };
  }

  private useLabelFont() {
    this.context.textAlign = 'center';
    this.context.textBaseline = 'middle';
    this.context.font = `650 15px ${FONT}`;
  }

  /** Text with an outline can be read on any background. */
  private outlinedText(
    text: string,
    x: number,
    y: number,
    colour: string,
    outline: string,
    outlineWidth: number,
  ) {
    const { context } = this;
    context.lineJoin = 'round';
    context.strokeStyle = outline;
    context.lineWidth = outlineWidth;
    context.strokeText(text, x, y);
    context.fillStyle = colour;
    context.fillText(text, x, y);
  }
}

/** Creates a pattern of diagonal white stripes. */
function createStripes(context: CanvasRenderingContext2D, pixelRatio: number): CanvasPattern {
  const size = Math.round(STRIPE_DISTANCE * pixelRatio);
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tileContext = tile.getContext('2d')!;
  tileContext.strokeStyle = '#fff';
  tileContext.lineWidth = 2.6 * pixelRatio;
  tileContext.beginPath();
  for (const shift of [-1, 0, 1]) {
    tileContext.moveTo((shift - 0.25) * size, 1.25 * size);
    tileContext.lineTo((shift + 1.25) * size, -0.25 * size);
  }
  tileContext.stroke();
  return context.createPattern(tile, 'repeat')!;
}
