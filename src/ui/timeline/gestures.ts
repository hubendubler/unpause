/** What the mouse, fingers, the wheel and the keyboard do on the timeline. */

import { addInView } from '../add-in-view';
import { add } from '../edit';
import { clamp } from '../motion';
import { hover, repaint, setHover } from '../painters';
import { type Edge, EdgeDrag, NewPauseDrag } from '../pause-drag';
import { interrupt } from '../presentation';
import { animate } from '../render-loop';
import { type ShownPause, shownPauses } from '../stage';
import { adding, dragging, pauses, pickAt, type Range, ride, selected, stops } from '../store';
import {
  coast,
  holdView,
  limits,
  MIN_SPAN,
  setView,
  showAll,
  showAround,
  view,
  wheelZoom,
  zoom,
  zoomed,
} from '../view';
import { wheelFactor } from '../wheel';
import type { Handles } from './handles';
import { AXIS_HEIGHT, type Scale } from './scale';
import { closestRange, suggestPause } from './suggestion';

/** How far away from a pause or a standstill the pointer may be, in pixels. */
const MOUSE_REACH = 4;
const FINGER_REACH = 14;
/** The same for the ends of a pause. */
const EDGE_REACH = 7;
/** A press that moves less than this is a click. */
const CLICK_TOLERANCE = 5;
/** Closer than this to the left or right side, the view moves along while a pause is dragged. */
const SCROLL_ZONE = 44;

export class Gestures {
  /** A pause that a click would add. It is outlined on the timeline. */
  suggestion: Range | null = null;
  /** Whether dragging the mouse from where it is now would add a pause. */
  canDraw = false;
  /**
   * How far away a standstill may be to be suggested, in pixels. Zero where a click does something
   * else.
   */
  private suggestionReach = 0;
  private lastMouseMove: PointerEvent | null = null;

  /** The horizontal position of each finger, or of the mouse while its button is down. */
  private readonly pressed = new Map<number, number>();
  /** Where the press began. */
  private press = { second: 0, x: 0, y: 0, time: 0, isMoving: false, canDraw: false };
  /** The seconds that two fingers have taken hold of. */
  private pinch: Range | null = null;
  /** The last positions of the pointer. They tell how fast it was when it was lifted. */
  private trail: { x: number; time: number }[] = [];
  private lastTap = { x: 0, time: -Infinity };

  private drag: EdgeDrag | NewPauseDrag | null = null;
  private dragX = 0;
  /** The distance from the pointer to the end of the pause when the drag began. */
  private dragOffset = 0;

  private readonly listeners = new AbortController();

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly scale: Scale,
    private readonly handles: Handles,
  ) {
    const { signal } = this.listeners;
    host.addEventListener('pointerdown', event => this.onPointerDown(event), { signal });
    host.addEventListener('pointermove', event => this.onPointerMove(event), { signal });
    host.addEventListener('pointerup', event => this.onPointerUp(event), { signal });
    host.addEventListener('pointercancel', event => this.onPointerCancel(event), { signal });
    host.addEventListener('pointerleave', event => this.onPointerLeave(event), { signal });
    host.addEventListener('keydown', event => this.onKeyDown(event), { signal });
    // The wheel also works over the buttons and the overview.
    const band = host.parentElement ?? host;
    band.addEventListener('wheel', event => this.onWheel(event), { signal, passive: false });
    addEventListener('keydown', event => this.onAnyKey(event), { signal, capture: true });
    addEventListener('keyup', event => this.onAnyKey(event), { signal, capture: true });
    this.listenToSafariPinch();
  }

  destroy() {
    this.listeners.abort();
  }

  /** Looks for a pause to suggest at the place of the pointer. */
  updateSuggestion() {
    const isPointing = hover.second !== null && !dragging.peek();
    this.suggestion = isPointing ? this.suggestAt(hover.second!) : null;
  }

  get isTouch(): boolean {
    return this.suggestionReach === FINGER_REACH;
  }

  private suggestAt(second: number): Range | null {
    return suggestPause(second, this.suggestionReach, this.scale.secondsPerPixel);
  }

  // --- pressing, moving and lifting the pointer --------------------------------------------------

  private onPointerDown(event: PointerEvent) {
    const isOnButton = this.handles.removeButton.contains(event.target as Node);
    if (event.button || !ride.value || isOnButton) return;
    interrupt();
    holdView();
    this.host.classList.add('pressed');
    this.host.setPointerCapture(event.pointerId);
    const x = this.toLocalX(event);
    this.pressed.set(event.pointerId, x);
    if (this.pressed.size > 1) {
      // Two fingers always zoom, even if the first one has already moved a pause.
      this.finishDrag(false);
      this.startPress(event);
      return;
    }

    const edge = this.findPressedEdge(event, x);
    if (!edge) {
      this.startPress(event);
      return;
    }
    event.preventDefault();
    if (pauses.value.some(pause => pause.id === edge.id)) {
      const drag = new EdgeDrag(edge.id, edge.edge, this.onDragFinished);
      this.startDrag(drag, x, this.scale.toX(drag.startSecond) - x);
    }
    this.handles.focus(edge.edge);
  }

  private onPointerMove(event: PointerEvent) {
    const x = this.toLocalX(event);
    if (!this.pressed.has(event.pointerId)) {
      if (event.pointerType === 'mouse') this.lookAt(event);
      return;
    }
    this.pressed.set(event.pointerId, x);
    if (this.drag) {
      this.dragX = x;
      this.updateDrag();
    } else if (this.pinch) {
      this.zoomWithFingers(this.pinch);
    } else if (this.press.isMoving || this.isBeyondClick(event, x)) {
      this.movePress(event, x);
    }
  }

  private isBeyondClick(event: PointerEvent, x: number): boolean {
    return Math.hypot(x - this.press.x, event.clientY - this.press.y) >= CLICK_TOLERANCE;
  }

  /** A press that moves draws a new pause or moves the view. */
  private movePress(event: PointerEvent, x: number) {
    if (!this.press.isMoving) {
      if (this.press.canDraw) {
        if (Math.abs(x - this.press.x) < CLICK_TOLERANCE) return;
        this.startNewPause(x);
        return;
      }
      this.press.isMoving = true;
      this.press.second = this.scale.toSecond(x);
      hover.second = null;
    }
    if (event.pointerType === 'mouse') this.canvas.style.cursor = 'grabbing';

    // The second that was pressed stays under the pointer.
    const span = view.to - view.from;
    const from = this.press.second - (x / this.scale.width) * span;
    setView(from, from + span);
    this.trail.push({ x, time: event.timeStamp });
    while (this.trail.length > 2 && event.timeStamp - this.trail[0].time > 90) this.trail.shift();
  }

  private zoomWithFingers(pinch: Range) {
    const [x1, x2] = this.pressed.values();
    const distance = Math.abs(x2 - x1);
    if (distance < 12) return;
    const { width } = this.scale;
    const { from: first, to: last } = limits();
    const pixelsPerSecond = distance / Math.abs(pinch.to - pinch.from || 1e-6);
    const span = clamp(width / pixelsPerSecond, MIN_SPAN, last - first);
    const from = (pinch.from + pinch.to) / 2 - ((x1 + x2) / 2 / width) * span;
    setView(from, from + span);
  }

  private onPointerUp(event: PointerEvent) {
    if (!this.pressed.delete(event.pointerId)) return;
    const x = this.toLocalX(event);
    if (this.drag) {
      // Whoever goes back to where a new pause began does not want it any more.
      const isBackAtStart =
        this.drag instanceof NewPauseDrag &&
        Math.abs(x - this.scale.toX(this.drag.startSecond)) < CLICK_TOLERANCE;
      this.finishDrag(!isBackAtStart);
    } else if (this.pressed.size) {
      this.continueWithOneFinger(event);
    } else if (this.press.isMoving) {
      this.pinch = null;
      this.coastOn(event, x);
    } else {
      this.pinch = null;
      const isLongPress = event.timeStamp - this.press.time > 500;
      if (event.pointerType === 'mouse' || !isLongPress) this.onTap(event, x);
    }
  }

  private onPointerCancel(event: PointerEvent) {
    if (!this.pressed.delete(event.pointerId)) return;
    if (this.drag) this.finishDrag(false);
    else if (this.pressed.size) this.continueWithOneFinger(event);
    else this.pinch = null;
  }

  private continueWithOneFinger(event: PointerEvent) {
    this.startPress(event);
    this.press.isMoving = true;
  }

  private onPointerLeave(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || this.pressed.size) return;
    this.suggestionReach = 0;
    this.lastMouseMove = null;
    this.canDraw = false;
    setHover(null);
  }

  /** Begins with the pointers that are down now. */
  private startPress(event: PointerEvent) {
    const [x, x2] = this.pressed.values();
    const { scale } = this;
    const isPinch = this.pressed.size === 2;
    this.pinch = isPinch ? { from: scale.toSecond(x), to: scale.toSecond(x2) } : null;
    this.press = {
      second: scale.toSecond(x),
      x,
      y: event.clientY,
      time: event.timeStamp,
      isMoving: this.pressed.size > 1,
      canDraw: this.pressed.size === 1 && this.canDrawAt(event, event.shiftKey),
    };
    this.trail = [{ x, time: event.timeStamp }];
  }

  /** Keeps the view moving if it was swiped. */
  private coastOn(event: PointerEvent, x: number) {
    const first = this.trail[0];
    const last = this.trail[this.trail.length - 1];
    const elapsed = event.timeStamp - first.time;
    const wasStillMoving = event.timeStamp - last.time < 60;
    if (this.trail.length < 2 || elapsed <= 8 || !wasStillMoving) return;
    const pixelsPerMillisecond = (x - first.x) / elapsed;
    coast((-pixelsPerMillisecond / this.scale.width) * (view.to - view.from));
  }

  // --- clicks and taps ---------------------------------------------------------------------------

  private onTap(event: PointerEvent, x: number) {
    const second = this.scale.toSecond(x);
    const isDoubleTap =
      event.timeStamp - this.lastTap.time < 320 && Math.abs(x - this.lastTap.x) < 30;
    if (isDoubleTap) {
      this.lastTap.time = -Infinity;
      this.onDoubleTap(x);
      return;
    }
    this.lastTap = { x, time: event.timeStamp };

    const isTouch = event.pointerType !== 'mouse';
    if (isTouch) this.suggestionReach = this.isOnAxis(event) ? 0 : FINGER_REACH;
    const reach = isTouch ? FINGER_REACH : MOUSE_REACH;
    const { t0 } = ride.value!;

    // A mouse has already brought up the outline, so a click adds the pause. With a finger, this
    // takes a second tap.
    const outlined = this.suggestion;
    const suggested = this.suggestAt(second);
    if (outlined && suggested?.from === outlined.from && suggested.to === outlined.to) {
      pickAt(add({ start: t0 + suggested.from, end: t0 + suggested.to }).id);
      return;
    }
    const pause = this.findPause(second, reach);
    if (!suggested && !pause && adding.value && this.press.canDraw) {
      pickAt(addInView(second).id);
      return;
    }
    hover.second = second;
    this.pick(second, reach, pause);
    repaint();
  }

  private onDoubleTap(x: number) {
    const canZoomIn = (view.to - view.from) * 0.4 >= MIN_SPAN;
    if (canZoomIn) zoom(0.4, x / this.scale.width);
    else showAll();
  }

  /** Selects a pause, or a long stop if there is no pause. Moves closer if it is very narrow. */
  private pick(second: number, reach: number, pause: ShownPause | undefined) {
    const { t0 } = ride.value!;
    let picked: Range | undefined = pause;
    if (pause) {
      pickAt(pause.id);
    } else {
      const longStops = stops.value.map(stop => ({
        stop,
        from: stop.start - t0,
        to: stop.end - t0,
      }));
      const found = closestRange(longStops, second, reach * this.scale.secondsPerPixel);
      if (found) pickAt(null, found.stop);
      picked = found;
    }
    if (picked && picked.to - picked.from < 90 * this.scale.secondsPerPixel) {
      hover.second = null;
      showAround(picked.from, picked.to);
    }
  }

  // --- the mouse without a button ----------------------------------------------------------------

  /** Shows what is under the mouse and what a click there would do. */
  private lookAt(event: PointerEvent, shiftKey = event.shiftKey) {
    const x = this.toLocalX(event);
    const second = this.scale.toSecond(x);
    const target = event.target as Element;
    const isOnButton = this.handles.removeButton.contains(target);
    const isOnAxis = this.isOnAxis(event);

    let edgeOf: string | null = null;
    if (target.closest('.edge')) edgeOf = selected.peek();
    else if (!isOnAxis && !adding.peek()) edgeOf = this.findEdge(x)?.id ?? null;

    this.lastMouseMove = event;
    this.canDraw = !isOnButton && !edgeOf && this.canDrawAt(event, shiftKey);
    this.suggestionReach = isOnButton || isOnAxis || edgeOf ? 0 : MOUSE_REACH;
    // The ends of the selected pause show their time themselves.
    const isOnSelectedEdge = edgeOf !== null && edgeOf === selected.peek();
    setHover(isOnButton || isOnSelectedEdge ? null : second);

    const chooseCursor = () => {
      if (edgeOf) return 'ew-resize';
      if (!isOnAxis && this.suggestAt(second)) return 'pointer';
      if (this.canDraw) return 'crosshair';
      if (zoomed.peek()) return 'grab';
      return !isOnAxis && this.findPause(second, MOUSE_REACH) ? 'pointer' : 'default';
    };
    this.canvas.style.cursor = chooseCursor();
  }

  private toLocalX(event: { clientX: number }): number {
    return event.clientX - this.canvas.getBoundingClientRect().left;
  }

  private isOnAxis(event: PointerEvent): boolean {
    const y = event.clientY - this.canvas.getBoundingClientRect().top;
    return y > this.scale.height - AXIS_HEIGHT;
  }

  private canDrawAt(event: PointerEvent, shiftKey: boolean): boolean {
    return (adding.peek() || shiftKey) && !this.isOnAxis(event);
  }

  private findPause(second: number, reach: number): ShownPause | undefined {
    return closestRange(shownPauses, second, reach * this.scale.secondsPerPixel);
  }

  private findPressedEdge(event: PointerEvent, x: number): { id: string; edge: Edge } | null {
    const handle = (event.target as Element).closest<HTMLElement>('.edge');
    if (handle && selected.value) return { id: selected.value, edge: handle.dataset.edge as Edge };
    const canPressEdge = event.pointerType === 'mouse' && !this.isOnAxis(event) && !adding.value;
    return canPressEdge ? this.findEdge(x) : null;
  }

  /** Returns the closest end of a pause, unless the pause is too narrow to tell its ends apart. */
  private findEdge(x: number): { id: string; edge: Edge } | null {
    let closest: { id: string; edge: Edge } | null = null;
    let leastDistance = EDGE_REACH;
    const compare = (id: string, edge: Edge, edgeX: number) => {
      const distance = Math.abs(edgeX - x);
      if (distance >= leastDistance) return;
      leastDistance = distance;
      closest = { id, edge };
    };
    for (const { id, from, to, open } of shownPauses) {
      const startX = this.scale.toX(from);
      const endX = this.scale.toX(to);
      if (endX - startX < 16) continue;
      compare(id, 'start', startX);
      if (!open) compare(id, 'end', endX);
    }
    return closest;
  }

  // --- dragging a pause --------------------------------------------------------------------------

  private startNewPause(x: number) {
    this.canvas.style.cursor = 'ew-resize';
    const reach = EDGE_REACH * this.scale.secondsPerPixel;
    this.startDrag(new NewPauseDrag(this.press.second, reach, this.onDragFinished), x, 0);
    this.updateDrag();
  }

  private startDrag(drag: EdgeDrag | NewPauseDrag, x: number, offset: number) {
    this.drag = drag;
    this.dragX = x;
    this.dragOffset = offset;
    let lastFrame: number | null = null;
    animate(now => {
      if (this.drag !== drag) return false;
      if (lastFrame !== null) this.scrollAtSides(now - lastFrame);
      lastFrame = now;
      return true;
    });
  }

  private updateDrag() {
    const second = this.scale.toSecond(this.dragX + this.dragOffset);
    this.drag?.move(second, EDGE_REACH * this.scale.secondsPerPixel);
  }

  /** Moves the view while the pointer is close to the left or right side of it. */
  private scrollAtSides(elapsed: number) {
    const x = this.dragX;
    const { width } = this.scale;
    let push = 0;
    if (x < SCROLL_ZONE) push = (x - SCROLL_ZONE) / SCROLL_ZONE;
    else if (x > width - SCROLL_ZONE) push = (x - width + SCROLL_ZONE) / SCROLL_ZONE;
    if (!push || !zoomed.peek()) return;
    const viewsPerMillisecond = clamp(push, -1.5, 1.5) * 0.0008;
    const step = viewsPerMillisecond * (view.to - view.from) * Math.min(40, elapsed);
    setView(view.from + step, view.to + step);
    this.updateDrag();
  }

  private finishDrag(keep: boolean) {
    const { drag } = this;
    this.drag = null;
    drag?.finish(keep);
  }

  /**
   * The drag also ends with the Escape key. Then the button may still be down, but it does nothing
   * any more.
   */
  private readonly onDragFinished = () => {
    if (this.drag) this.pressed.clear();
    this.drag = null;
  };

  // --- wheel and keyboard ------------------------------------------------------------------------

  /** Turning the wheel zooms. Scrolling sideways or with Shift moves the view. */
  private onWheel(event: WheelEvent) {
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : 1;
    const sideways = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
    const deltaX = sideways * pixels;
    const isSideways = event.shiftKey || Math.abs(deltaX) > Math.abs(event.deltaY * pixels);
    if (deltaX && isSideways && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      interrupt();
      holdView();
      const step = (deltaX / this.scale.width) * (view.to - view.from);
      setView(view.from + step, view.to + step);
      return;
    }

    const factor = wheelFactor(event);
    if (factor === null) return;
    event.preventDefault();
    interrupt();
    const canZoom = factor < 1 || zoomed.peek();
    if (canZoom) wheelZoom(factor, this.placeOfWheel(event));
  }

  /**
   * Returns the place under the pointer as a share of the view, from 0 to 1. It stays there while
   * zooming.
   */
  private placeOfWheel(event: WheelEvent): number {
    const share = clamp(this.toLocalX(event) / this.scale.width, 0, 1);
    const isOverOverview = (event.target as Element).closest('.strip');
    if (!isOverOverview) return share;
    const { from: first, to: last } = limits();
    const second = first + share * (last - first);
    const place = (second - view.from) / (view.to - view.from);
    return place >= 0 && place <= 1 ? place : 0.5;
  }

  /** Safari has its own events for pinching on a trackpad. */
  private listenToSafariPinch() {
    type PinchEvent = Event & { scale: number; clientX: number };
    let start = { span: 1, second: 0, share: 0.5 };
    const listen = (type: string, onPinch: (event: PinchEvent) => void) => {
      const listener = (event: Event) => {
        event.preventDefault();
        if (!this.pressed.size) onPinch(event as PinchEvent);
      };
      const { signal } = this.listeners;
      this.host.addEventListener(type, listener, { signal, passive: false });
    };
    listen('gesturestart', event => {
      interrupt();
      holdView();
      const x = this.toLocalX(event);
      start = {
        span: view.to - view.from,
        second: this.scale.toSecond(x),
        share: x / this.scale.width,
      };
    });
    listen('gesturechange', ({ scale }) => {
      const span = start.span / scale;
      setView(start.second - start.share * span, start.second + (1 - start.share) * span);
    });
  }

  private onKeyDown(event: KeyboardEvent) {
    const hasModifier = event.altKey || event.ctrlKey || event.metaKey;
    if (event.target !== this.host || hasModifier) return;
    const moveBy = (share: number) => {
      const step = share * (view.to - view.from);
      holdView();
      setView(view.from + step, view.to + step);
    };
    switch (event.key) {
      case 'ArrowLeft':
        moveBy(-0.15);
        break;
      case 'ArrowRight':
        moveBy(0.15);
        break;
      case 'PageUp':
        moveBy(-0.8);
        break;
      case 'PageDown':
        moveBy(0.8);
        break;
      case '+':
      case '=':
        zoom(0.5);
        break;
      case '-':
        zoom(2);
        break;
      case 'Home':
      case '0':
        showAll();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  private onAnyKey(event: KeyboardEvent) {
    // With Shift, dragging adds a pause. The cursor shows that at once, not only when the mouse
    // moves.
    if (event.key === 'Shift' && this.lastMouseMove && !this.pressed.size) {
      this.lookAt(this.lastMouseMove, event.type === 'keydown');
    }
    // The timeline only shows that it has the focus if it is used with the keyboard.
    const isModifier = ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key);
    if (!isModifier) this.host.classList.remove('pressed');
  }
}
