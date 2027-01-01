/** What the mouse, fingers, the wheel and the keyboard do on the map. */

import { hover, setHover } from '../painters';
import { EdgeDrag } from '../pause-drag';
import { interrupt } from '../presentation';
import { wide } from '../stage';
import { pickAt, ride, selected } from '../store';
import { glide, showAround, view } from '../view';
import { wheelFactor } from '../wheel';
import { type Camera, detached } from './camera';
import type { MapPainter } from './map-painter';
import type { Grip, MapMarks } from './marks';
import type { Point } from './projection';
import type { RouteView } from './route-view';

/** How far away from a mark, a grip or the route the pointer may be, in pixels. */
const MOUSE_REACH = { mark: 4, grip: 15, route: 14 };
const FINGER_REACH = { mark: 12, grip: 26, route: 24 };
/** Within this distance, a dragged end jumps to the place where the rider stopped or rode off. */
const SNAP_DISTANCE = 12;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** What the gestures need from the map. */
interface MapParts {
  host: HTMLElement;
  canvas: HTMLCanvasElement;
  camera: Camera;
  marks: MapMarks;
  painter: MapPainter;
  /** Null as long as there is no ride. */
  getRouteView(): RouteView | null;
  repaint(): void;
}

export class MapGestures {
  /** The position of each finger, or of the mouse while its button is down. */
  private readonly pressed = new Map<number, Point>();
  private press = { x: 0, y: 0, time: 0, isMoving: false };
  /**
   * The place on the ground that the pointer has taken hold of. With two fingers, it is between
   * them.
   */
  private hold = { ground: { x: 0, y: 0 }, scale: 1, fingerDistance: 0 };
  /** The last positions of the pointer. They tell how fast it was when it was lifted. */
  private trail: { x: number; y: number; time: number }[] = [];
  private lastTap = { x: 0, y: 0, time: -Infinity };
  /**
   * The end of a pause that is being dragged, and how far the pointer was from it at the beginning.
   */
  private drag: { edgeDrag: EdgeDrag; second: number; offset: Point } | null = null;
  private readonly listeners = new AbortController();

  constructor(private readonly map: MapParts) {
    const { host } = map;
    const { signal } = this.listeners;
    host.addEventListener('pointerdown', event => this.onPointerDown(event), { signal });
    host.addEventListener('pointermove', event => this.onPointerMove(event), { signal });
    host.addEventListener('pointerup', event => this.onPointerUp(event), { signal });
    host.addEventListener('pointercancel', event => this.onPointerCancel(event), { signal });
    host.addEventListener('pointerleave', event => this.onPointerLeave(event), { signal });
    host.addEventListener('keydown', event => this.onKeyDown(event), { signal });
    host.addEventListener('wheel', event => this.onWheel(event), { signal, passive: false });
    host.addEventListener('touchmove', preventScrollingWithTwoFingers, { signal, passive: false });
    this.listenToSafariPinch();
  }

  destroy() {
    this.listeners.abort();
  }

  // --- pressing, moving and lifting the pointer --------------------------------------------------

  private onPointerDown(event: PointerEvent) {
    const isOnControl = (event.target as Element).closest('button, a');
    if (event.button || !this.map.getRouteView() || isOnControl) return;
    const { camera, host, marks } = this.map;
    const point = this.toPoint(event);
    interrupt();
    host.setPointerCapture(event.pointerId);
    this.pressed.set(event.pointerId, point);
    if (this.pressed.size > 1) {
      this.finishDrag(false);
      camera.detach();
      this.takeHold();
      this.press.isMoving = true;
      return;
    }

    const grip = marks.findGrip(point, reachOf(event).grip);
    if (grip) {
      event.preventDefault();
      this.startDrag(grip, point);
      return;
    }
    if (detached.peek()) camera.stop();
    this.press = { ...point, time: event.timeStamp, isMoving: false };
    this.takeHold();
  }

  private onPointerMove(event: PointerEvent) {
    if (!this.map.getRouteView()) return;
    const point = this.toPoint(event);
    if (!this.pressed.has(event.pointerId)) {
      if (event.pointerType === 'mouse') this.lookAt(point);
      return;
    }
    this.pressed.set(event.pointerId, point);
    if (this.drag) this.updateDrag(point);
    else if (this.canMoveMap(event, point)) this.moveMap(event, point);
  }

  private canMoveMap(event: PointerEvent, point: Point): boolean {
    if (this.pressed.size > 1) return true;
    // On a phone, one finger scrolls the page unless the map fills it.
    if (event.pointerType === 'touch' && !wide.peek()) return false;
    return this.press.isMoving || distance(point, this.press) >= 4;
  }

  private moveMap(event: PointerEvent, point: Point) {
    const { camera, canvas, marks } = this.map;
    const isPinch = this.pressed.size > 1;
    if (!isPinch && !this.press.isMoving) {
      this.press.isMoving = true;
      camera.detach();
      this.hold = {
        ground: camera.toGround(this.press),
        scale: camera.scale,
        fingerDistance: 0,
      };
      this.trail = [];
      hover.second = null;
      marks.hovered = null;
    }

    const { centre, fingerDistance } = this.measureFingers();
    let { scale } = camera;
    if (isPinch && this.hold.fingerDistance > 10) {
      scale = camera.clampScale((this.hold.scale * fingerDistance) / this.hold.fingerDistance);
    }
    camera.place(this.hold.ground, centre, scale);
    canvas.style.cursor = 'grabbing';
    this.trail.push({ ...point, time: event.timeStamp });
    while (this.trail.length > 2 && event.timeStamp - this.trail[0].time > 90) this.trail.shift();
    this.map.repaint();
  }

  private onPointerUp(event: PointerEvent) {
    if (!this.pressed.delete(event.pointerId)) return;
    const point = this.toPoint(event);
    if (this.drag) {
      this.finishDrag(true);
    } else if (this.pressed.size) {
      this.takeHold();
    } else {
      this.map.canvas.style.cursor = '';
      if (this.press.isMoving) this.driftOn(event, point);
      else if (event.timeStamp - this.press.time < 500) this.onTap(event, point);
    }
  }

  private onPointerCancel(event: PointerEvent) {
    if (!this.pressed.delete(event.pointerId)) return;
    if (this.drag) this.finishDrag(false);
    else if (this.pressed.size) this.takeHold();
    else this.map.canvas.style.cursor = '';
  }

  private onPointerLeave(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || this.pressed.size) return;
    this.map.marks.hovered = null;
    this.map.painter.labelsPointer = false;
    setHover(null);
  }

  /** The place that is between the fingers now stays there while they move. */
  private takeHold() {
    const { camera } = this.map;
    const { centre, fingerDistance } = this.measureFingers();
    this.hold = { ground: camera.toGround(centre), scale: camera.scale, fingerDistance };
    this.trail = [];
  }

  /** With a single finger, or the mouse, the distance is zero. */
  private measureFingers(): { centre: Point; fingerDistance: number } {
    const [a, b = a] = this.pressed.values();
    return { centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, fingerDistance: distance(a, b) };
  }

  /** Keeps the map moving if it was swiped. */
  private driftOn(event: PointerEvent, { x, y }: Point) {
    const first = this.trail[0];
    const last = this.trail[this.trail.length - 1];
    if (this.trail.length > 1) {
      const elapsed = event.timeStamp - first.time;
      const wasStillMoving = event.timeStamp - last.time < 60;
      if (elapsed > 8 && wasStillMoving) {
        this.map.camera.startDrift({ x: (x - first.x) / elapsed, y: (y - first.y) / elapsed });
      }
    }
    this.map.repaint();
  }

  // --- clicks and taps ---------------------------------------------------------------------------

  private onTap(event: PointerEvent, point: Point) {
    const isDoubleTap =
      event.timeStamp - this.lastTap.time < 320 && distance(point, this.lastTap) < 30;
    if (isDoubleTap) {
      this.lastTap.time = -Infinity;
      this.map.camera.zoomAt(2.5, point);
      this.map.repaint();
      return;
    }
    this.lastTap = { ...point, time: event.timeStamp };

    const reach = reachOf(event);
    const mark = this.map.marks.findMark(point, reach.mark);
    if (mark) {
      pickAt(mark.id, mark.stop);
      showAround(mark.from, mark.to);
      return;
    }
    // On a phone it is hard to hit the route on the small map, so a tap makes the map larger
    // instead.
    if (event.pointerType !== 'mouse' && !wide.peek()) {
      wide.value = true;
      return;
    }
    const second = this.map.getRouteView()!.secondAt(point, reach.route);
    if (second === null) {
      pickAt(null);
      return;
    }
    const span = Math.min(view.to - view.from, 1200);
    glide(second - span / 2, second + span / 2);
    hover.second = second;
  }

  /** Shows which pause or which time is under the mouse. */
  private lookAt(point: Point) {
    const { canvas, marks, painter } = this.map;
    const grip = marks.findGrip(point, MOUSE_REACH.grip);
    const mark = grip ? null : marks.findMark(point, MOUSE_REACH.mark);
    const second =
      grip || mark ? null : this.map.getRouteView()!.secondAt(point, MOUSE_REACH.route);
    marks.hovered = mark;
    painter.labelsPointer = second !== null;
    setHover(second);
    canvas.style.cursor = mark || second !== null ? 'pointer' : 'grab';
  }

  private toPoint(event: { clientX: number; clientY: number }): Point {
    const { left, top } = this.map.canvas.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }

  // --- dragging the end of a pause along the route -----------------------------------------------

  private startDrag(grip: Grip, point: Point) {
    const edgeDrag = new EdgeDrag(selected.value!, grip.edge, () => {
      // After the Escape key, the button may still be down, but it does nothing any more.
      if (this.drag) this.pressed.clear();
      this.drag = null;
    });
    this.drag = {
      edgeDrag,
      second: edgeDrag.startSecond,
      offset: { x: grip.x - point.x, y: grip.y - point.y },
    };
  }

  private updateDrag(pointer: Point) {
    const drag = this.drag!;
    const routeView = this.map.getRouteView()!;
    const { t0 } = ride.value!;
    const point = { x: pointer.x + drag.offset.x, y: pointer.y + drag.offset.y };
    drag.second = routeView.secondAlongRoute(point, drag.second);

    const nearbySnaps = drag.edgeDrag.snapTimes
      .map(time => time - t0)
      .filter(second => {
        const snapPoint = routeView.pointAfter(Math.round(second));
        const isSameLap = Math.abs(second - drag.second) < 7200;
        return isSameLap && distance(snapPoint, point) < SNAP_DISTANCE;
      });
    // A stop takes a while, but it is a single place on the map. A pause begins with it and ends
    // after it.
    const { edge } = drag.edgeDrag;
    let second = drag.second;
    if (nearbySnaps.length) {
      second = edge === 'end' ? Math.max(...nearbySnaps) : Math.min(...nearbySnaps);
    }
    drag.edgeDrag.move(second, 0);
  }

  private finishDrag(keep: boolean) {
    const { drag } = this;
    this.drag = null;
    drag?.edgeDrag.finish(keep);
  }

  // --- wheel and keyboard ------------------------------------------------------------------------

  private onWheel(event: WheelEvent) {
    if (!this.map.getRouteView()) return;
    const factor = wheelFactor(event);
    if (factor === null) return;
    event.preventDefault();
    interrupt();
    this.map.camera.zoomAt(1 / factor, this.toPoint(event));
    this.map.repaint();
  }

  /** Safari has its own events for pinching on a trackpad. */
  private listenToSafariPinch() {
    type PinchEvent = Event & { scale: number; clientX: number; clientY: number };
    let lastScale = 1;
    const listen = (type: string, onPinch: (event: PinchEvent) => void) => {
      const listener = (event: Event) => {
        event.preventDefault();
        if (!this.pressed.size && this.map.getRouteView()) onPinch(event as PinchEvent);
      };
      const { signal } = this.listeners;
      this.map.host.addEventListener(type, listener, { signal, passive: false });
    };
    listen('gesturestart', () => {
      lastScale = 1;
    });
    listen('gesturechange', event => {
      this.map.camera.zoomAt(event.scale / lastScale, this.toPoint(event));
      this.map.repaint();
      lastScale = event.scale;
    });
  }

  private onKeyDown(event: KeyboardEvent) {
    const { host, camera } = this.map;
    const hasModifier = event.altKey || event.ctrlKey || event.metaKey;
    if (event.target !== host || hasModifier || !this.map.getRouteView()) return;
    const step = 70;
    const moveBy = (x: number, y: number) => {
      camera.detach();
      camera.moveBy({ x, y });
    };
    switch (event.key) {
      case 'ArrowLeft':
        moveBy(-step, 0);
        break;
      case 'ArrowRight':
        moveBy(step, 0);
        break;
      case 'ArrowUp':
        moveBy(0, -step);
        break;
      case 'ArrowDown':
        moveBy(0, step);
        break;
      case '+':
      case '=':
        camera.zoomAtCentre(1.8);
        break;
      case '-':
        camera.zoomAtCentre(1 / 1.8);
        break;
      case '0':
      case 'Home':
        camera.attach();
        break;
      default:
        return;
    }
    this.map.repaint();
    event.preventDefault();
  }
}

function reachOf(event: PointerEvent) {
  return event.pointerType === 'mouse' ? MOUSE_REACH : FINGER_REACH;
}

/** One finger scrolls the page, two fingers move the map. */
function preventScrollingWithTwoFingers(event: TouchEvent) {
  if (event.touches.length > 1 && event.cancelable) event.preventDefault();
}
