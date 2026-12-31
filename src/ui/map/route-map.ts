/** The map of the route. It follows the timeline, and pauses can be selected and moved on it. */

import { effect } from '@preact/signals';
import { miles } from '../format';
import { clamp, mix } from '../motion';
import { addPainter, repaint } from '../painters';
import { held } from '../pause-drag';
import { invalidate, type Painter } from '../render-loop';
import { marks, picked, ride, selected } from '../store';
import { Camera, covered, detached } from './camera';
import { MapGestures } from './map-gestures';
import { MapPainter } from './map-painter';
import { MapMarks } from './marks';
import { toCoordinates, toZoomLevel } from './projection';
import { RouteView } from './route-view';
import type { StreetMap } from './street-map';

/**
 * If a frame takes longer than this on average, the map only paints every other frame. In
 * milliseconds.
 */
const SLOW_FRAME = 26;

export class RouteMap implements Painter {
  private readonly canvas = document.createElement('canvas');
  private readonly camera = new Camera();
  private readonly marks = new MapMarks(this.camera);
  private readonly painter = new MapPainter(this.canvas.getContext('2d')!, this.camera, this.marks);
  private readonly gestures: MapGestures;
  private readonly cleanUp: (() => void)[];
  private routeView: RouteView | null = null;
  private streetMap: StreetMap | null = null;

  /** False while the map is scrolled out of view. Nothing is painted then. */
  private isInSight = true;
  private isMoving = false;
  private lastPaint = 0;
  private lastFrame = 0;
  private averageFrame = 16;
  private hasSkippedFrame = false;

  constructor(private readonly host: HTMLElement) {
    host.append(this.canvas);
    this.gestures = new MapGestures({
      host,
      canvas: this.canvas,
      camera: this.camera,
      marks: this.marks,
      painter: this.painter,
      getRouteView: () => this.routeView,
      repaint: () => invalidate(this),
    });

    const listeners = new AbortController();
    const { signal } = listeners;
    const resizeObserver = new ResizeObserver(() => this.resize());
    resizeObserver.observe(host);
    const sightObserver = new IntersectionObserver(
      entries => {
        this.isInSight = entries[entries.length - 1].isIntersecting;
        repaint();
      },
      { rootMargin: '60px' },
    );
    sightObserver.observe(host);
    const onScroll = () => {
      if (this.measureHeightBelowWindow()) invalidate(this);
    };
    addEventListener('scroll', onScroll, { signal, passive: true });

    const onThemeChange = () => {
      this.readColours();
      repaint();
    };
    const darkTheme = matchMedia('(prefers-color-scheme: dark)');
    darkTheme.addEventListener('change', onThemeChange, { signal });

    this.cleanUp = [
      () => listeners.abort(),
      () => resizeObserver.disconnect(),
      () => sightObserver.disconnect(),
      () => this.gestures.destroy(),
      addPainter(this),
      effect(() => this.repaintWhenMarksChange()),
    ];
    void document.fonts?.ready.then(repaint);
  }

  destroy() {
    for (const cleanUp of this.cleanUp) cleanUp();
    this.setStreetMap(null);
    this.host.replaceChildren();
    detached.value = false;
  }

  /** Shows a street map below the route, or removes it. */
  setStreetMap(streetMap: StreetMap | null) {
    this.streetMap?.destroy();
    this.streetMap = streetMap;
    this.painter.hasStreetMap = streetMap !== null;
    repaint();
  }

  zoom(factor: number) {
    if (!this.routeView) return;
    this.camera.zoomAtCentre(factor);
    invalidate(this);
  }

  /** Follows the timeline again after the map was moved. */
  followTimeline() {
    this.camera.attach();
    invalidate(this);
  }

  /** An effect runs again whenever one of the signals changes that it has read. */
  private repaintWhenMarksChange() {
    void marks.value;
    void selected.value;
    void picked.value;
    void held.value;
    void miles.value;
    void covered.value;
    repaint();
  }

  private readColours() {
    // A canvas cannot use CSS variables. The style sheet passes the colours of the theme in these
    // properties.
    const { color, caretColor, textDecorationColor } = getComputedStyle(this.host);
    this.painter.colours = { ink: color, paper: caretColor, quiet: textDecorationColor };
  }

  private resize() {
    const { host, canvas, camera } = this;
    const pixelRatio = Math.min(3, devicePixelRatio || 1);
    camera.width = host.clientWidth;
    camera.height = host.clientHeight;
    canvas.width = Math.round(camera.width * pixelRatio);
    canvas.height = Math.round(camera.height * pixelRatio);
    this.painter.pixelRatio = pixelRatio;
    this.readColours();
    this.measureHeightBelowWindow();
    this.streetMap?.resize();
    camera.jump();
    this.paint(performance.now());
  }

  /**
   * On a large screen, the map is as tall as the window and starts below the timeline, so its lower
   * part is hidden until the page is scrolled. Measures the height of this part and returns whether
   * it has changed.
   */
  private measureHeightBelowWindow(): boolean {
    const card = this.host.closest<HTMLElement>('.route')!;
    const isBesideLists = getComputedStyle(card).position === 'sticky';
    let height = 0;
    if (isBesideLists) {
      const below = Math.round(card.getBoundingClientRect().bottom - innerHeight);
      // If only a small strip is visible, the route is not squeezed into it.
      const max = Math.round(this.camera.height * 0.42);
      height = clamp(below, 0, max);
    }
    if (height === this.camera.heightBelowWindow) return false;
    this.camera.heightBelowWindow = height;
    card.style.setProperty('--fold', `${height}px`);
    return true;
  }

  // --- painting ----------------------------------------------------------------------------------

  paint(now: number) {
    const openRide = ride.peek();
    const { camera } = this;
    if (!openRide?.route.levels.length || !camera.width || !camera.height) return;
    if (this.routeView?.route !== openRide.route) {
      this.routeView = new RouteView(openRide.route, camera);
      camera.setRoute(openRide.route);
    }
    if (!this.isInSight) {
      camera.jump();
      return;
    }
    if (this.shouldSkipFrame(now)) {
      invalidate(this);
      return;
    }

    const elapsed = this.isMoving ? clamp(now - this.lastPaint, 1, 80) : 16;
    this.lastPaint = now;
    this.isMoving = camera.step(elapsed);
    this.moveStreetMap(this.routeView);
    this.painter.paint(openRide, this.routeView);
    if (this.isMoving) invalidate(this);
  }

  /**
   * On a slow device the timeline is more important, so the map only follows it with half of the
   * frames.
   */
  private shouldSkipFrame(now: number): boolean {
    const duration = now - this.lastFrame;
    this.lastFrame = now;
    const isContinuous = this.isMoving || duration < 120;
    this.averageFrame = isContinuous ? mix(this.averageFrame, Math.min(duration, 200), 0.15) : 16;
    const isUsed = detached.peek() || held.peek() !== null;
    this.hasSkippedFrame = !this.hasSkippedFrame && !isUsed && this.averageFrame > SLOW_FRAME;
    return this.hasSkippedFrame;
  }

  private moveStreetMap({ route }: RouteView) {
    if (!this.streetMap) return;
    const { lat, lon } = toCoordinates(route, this.camera.centre);
    this.streetMap.move(lon, lat, toZoomLevel(route, this.camera.scale));
  }
}
