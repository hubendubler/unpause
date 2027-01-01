/**
 * The narrow strip below the timeline. It shows the whole ride, with a frame around the part in
 * view.
 */

import type { OpenRide } from '../../engine/engine';
import { createCurve } from '../curve';
import { CachedLayer } from '../layer';
import { addPainter } from '../painters';
import { interrupt } from '../presentation';
import type { Painter } from '../render-loop';
import { restoredRanges, shownPauses } from '../stage';
import { ride } from '../store';
import { YELLOW } from '../theme';
import { holdView, limits, setView, view, zoomed } from '../view';
import { RIDING } from './chart';

const BACKGROUND = '#26282a';

export class Overview implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d', { alpha: false })!;
  /** The strip without the frame. It only has to be painted again when a pause changes. */
  private readonly rideLayer = new CachedLayer();
  /** The area below the speed curve. It stays the same as long as the ride and the size do. */
  private curve: { of: OpenRide; area: Path2D } | null = null;
  private width = 0;
  private height = 0;
  private pixelRatio = 1;
  private readonly cleanUp: (() => void)[];

  /** The pointer that moves the frame, and its distance in seconds from the centre of the frame. */
  private drag: { pointerId: number; offset: number } | null = null;

  constructor(private readonly host: HTMLElement) {
    const { canvas } = this;
    host.append(canvas);
    canvas.addEventListener('pointerdown', event => this.onPointerDown(event));
    canvas.addEventListener('pointermove', event => this.onPointerMove(event));
    canvas.addEventListener('pointerup', () => this.endDrag());
    canvas.addEventListener('pointercancel', () => this.endDrag());

    const resizeObserver = new ResizeObserver(() => {
      this.resize();
      this.paint();
    });
    resizeObserver.observe(host);
    this.cleanUp = [() => resizeObserver.disconnect(), addPainter(this)];
  }

  destroy() {
    for (const cleanUp of this.cleanUp) cleanUp();
    this.host.replaceChildren();
  }

  private resize() {
    const { host, canvas } = this;
    this.width = host.clientWidth;
    this.height = host.clientHeight;
    this.pixelRatio = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(this.width * this.pixelRatio);
    canvas.height = Math.round(this.height * this.pixelRatio);
    this.rideLayer.resize(canvas.width, canvas.height);
    this.curve = null;
  }

  // --- moving the frame --------------------------------------------------------------------------

  private onPointerDown(event: PointerEvent) {
    if (event.button || !ride.value) return;
    interrupt();
    const second = this.toSecond(event);
    const isInView = second > view.from && second < view.to;
    if (!zoomed.peek()) {
      const span = Math.max(300, (view.to - view.from) / 8);
      setView(second - span / 2, second + span / 2);
    } else if (!isInView) {
      this.centreOn(second);
    }
    holdView();
    const centre = (view.from + view.to) / 2;
    const offset = isInView && zoomed.peek() ? centre - second : 0;
    this.drag = { pointerId: event.pointerId, offset };
    this.canvas.setPointerCapture(event.pointerId);
  }

  private onPointerMove(event: PointerEvent) {
    if (this.drag?.pointerId !== event.pointerId) return;
    this.centreOn(this.toSecond(event) + this.drag.offset);
  }

  private endDrag() {
    this.drag = null;
  }

  private centreOn(second: number) {
    const halfSpan = (view.to - view.from) / 2;
    setView(second - halfSpan, second + halfSpan);
  }

  private toSecond(event: PointerEvent): number {
    const { from, to } = limits();
    const x = event.clientX - this.canvas.getBoundingClientRect().left;
    return from + (x / this.width) * (to - from);
  }

  private readonly toX = (second: number): number => {
    const { from, to } = limits();
    return ((second - from) / (to - from)) * this.width;
  };

  // --- drawing -----------------------------------------------------------------------------------

  paint() {
    const openRide = ride.peek();
    const { context, pixelRatio } = this;
    if (!openRide || !this.width) return;
    this.rideLayer.drawOn(context, shownPauses, () => this.paintRide(openRide));
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    if (zoomed.peek()) this.paintFrame();
  }

  private paintRide(openRide: OpenRide) {
    const { toX, width, height, pixelRatio } = this;
    const { context } = this.rideLayer;
    const area = this.getCurve(openRide);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, width, height);
    context.fillStyle = RIDING;
    context.fill(area);

    for (const pause of shownPauses) {
      const x = toX(pause.from);
      const pauseWidth = Math.max(1.5, toX(pause.to) - x);
      context.globalAlpha = pause.opacity;
      context.fillStyle = BACKGROUND;
      context.fillRect(x, 0, pauseWidth, height);
      context.fillStyle = 'rgba(255,255,255,.42)';
      context.fillRect(x, 4, pauseWidth, height - 4);
    }

    const restored = new Path2D();
    for (const { from, to } of restoredRanges()) {
      const x = toX(from);
      restored.rect(x, 0, Math.max(2, toX(to) - x), height);
    }
    context.save();
    context.globalAlpha = 1;
    context.clip(restored);
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, width, height);
    context.fillStyle = YELLOW;
    context.fill(area);
    context.restore();
  }

  private getCurve(openRide: OpenRide): Path2D {
    if (this.curve?.of !== openRide) {
      const { levels, top } = openRide.speed;
      const { from, to } = limits();
      const toY = (speed: number) => this.height - (Math.min(top, speed) / top) * (this.height - 8);
      this.curve = { of: openRide, area: createCurve(levels, from, to, this.toX, toY).area };
    }
    return this.curve.area;
  }

  private paintFrame() {
    const { context, toX, width, height } = this;
    const from = toX(view.from);
    const to = Math.max(from + 6, toX(view.to));
    context.fillStyle = 'rgba(24,25,26,.62)';
    context.fillRect(0, 0, from, height);
    context.fillRect(to, 0, width - to, height);
    context.strokeStyle = '#fff';
    context.lineWidth = 2;
    context.beginPath();
    context.roundRect(from + 1, 1, Math.max(4, to - from - 2), height - 2, 5);
    context.stroke();
  }
}
