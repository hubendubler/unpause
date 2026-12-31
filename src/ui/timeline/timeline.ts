/**
 * The large timeline. It shows the speed and the pauses of the part of the ride that is in view.
 */

import { effect } from '@preact/signals';
import type { OpenRide } from '../../engine/engine';
import { miles, words } from '../format';
import { CachedLayer } from '../layer';
import { addPainter, hover, repaint, version } from '../painters';
import type { Painter } from '../render-loop';
import { adding, dragging, ride, selected } from '../store';
import { Chart } from './chart';
import { Gestures } from './gestures';
import { Handles } from './handles';
import { Overlay } from './overlay';
import { Scale } from './scale';

export class Timeline implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d', { alpha: false })!;
  private readonly scale = new Scale();
  /** The chart without the mark for the pointer. */
  private readonly chartLayer = new CachedLayer();
  private readonly chart = new Chart(this.chartLayer.context, this.scale);
  private readonly overlay = new Overlay(this.context, this.scale);
  private readonly handles: Handles;
  private readonly gestures: Gestures;
  private readonly cleanUp: (() => void)[];

  constructor(private readonly host: HTMLElement) {
    host.append(this.canvas);
    this.handles = new Handles(host, this.scale);
    this.gestures = new Gestures(host, this.canvas, this.scale, this.handles);

    const resizeObserver = new ResizeObserver(() => {
      this.resize();
      this.paint();
    });
    resizeObserver.observe(host);
    this.cleanUp = [
      () => resizeObserver.disconnect(),
      () => this.gestures.destroy(),
      addPainter(this),
      effect(() => this.repaintWhenSelectionChanges()),
      effect(() => this.showWhetherAdding(adding.value)),
    ];
    void document.fonts?.ready.then(() => {
      this.handles.resetLabelWidth();
      repaint();
    });
  }

  destroy() {
    for (const cleanUp of this.cleanUp) cleanUp();
    this.host.replaceChildren();
  }

  /** An effect runs again whenever one of the signals changes that it has read. */
  private repaintWhenSelectionChanges() {
    void selected.value;
    void miles.value;
    repaint();
  }

  private showWhetherAdding(isAdding: boolean) {
    this.host.classList.toggle('adding', isAdding);
    if (isAdding) hover.second = null;
    repaint();
  }

  private resize() {
    const { host, canvas, scale } = this;
    scale.width = host.clientWidth;
    scale.height = host.clientHeight;
    scale.pixelRatio = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(scale.width * scale.pixelRatio);
    canvas.height = Math.round(scale.height * scale.pixelRatio);
    this.chartLayer.resize(canvas.width, canvas.height);
    this.chart.resize();
  }

  paint() {
    const openRide = ride.peek();
    const { context, scale } = this;
    if (!openRide || !scale.width || !scale.height) return;
    scale.topSpeed = openRide.speed.top;
    this.chartLayer.drawOn(context, version, () => {
      this.chart.paint(openRide);
      this.handles.update(openRide);
    });
    context.setTransform(scale.pixelRatio, 0, 0, scale.pixelRatio, 0, 0);
    this.paintOverlay(openRide);
  }

  private paintOverlay(openRide: OpenRide) {
    const { overlay, gestures } = this;
    gestures.updateSuggestion();
    if (dragging.peek()) return;
    overlay.occupied = this.handles.labels;
    if (gestures.suggestion) {
      const { from, to } = gestures.suggestion;
      const action = gestures.isTouch ? 'Tap' : 'Click';
      overlay.paintSuggestion(
        gestures.suggestion,
        `${action} to add a pause of ${words(to - from)}`,
      );
    } else if (hover.second !== null) {
      const hint = gestures.canDraw ? 'Drag to add a pause' : undefined;
      overlay.paintPointer(openRide, hover.second, hint);
    } else if (adding.peek()) {
      overlay.paintLabel('Drag over the timeline to add a pause', this.scale.width / 2);
    }
  }
}
