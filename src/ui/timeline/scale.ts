/** Converts between the ride and the pixels of the timeline. */

import { view } from '../view';

/** Height of the area above the chart, where the times of the selected pause are. */
export const HEADER_HEIGHT = 38;
/** Height of the time axis below the chart. */
export const AXIS_HEIGHT = 28;

export class Scale {
  /** The size of the timeline. A CSS pixel can have several pixels on the screen. */
  width = 0;
  height = 0;
  pixelRatio = 1;
  /** The speed at the top of the chart, in metres per second. */
  topSpeed = 1;

  get chartBottom(): number {
    return this.height - AXIS_HEIGHT;
  }

  /** Pixels for one metre per second. */
  get speedScale(): number {
    return (this.chartBottom - HEADER_HEIGHT) / this.topSpeed;
  }

  get secondsPerPixel(): number {
    return (view.to - view.from) / this.width;
  }

  readonly toX = (second: number): number =>
    ((second - view.from) / (view.to - view.from)) * this.width;

  readonly toY = (speed: number): number =>
    this.chartBottom - Math.min(this.topSpeed, speed) * this.speedScale;

  toSecond(x: number): number {
    return view.from + (x / this.width) * (view.to - view.from);
  }
}
