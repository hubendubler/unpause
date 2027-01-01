/**
 * The timeline with the ride of 100 hours, and a stopwatch around the drawing. Import this module
 * with `?second-copy`. It then has a state of its own, and the other timeline stays as it is.
 */

import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import type { OpenRide } from '../src/engine/engine';
import { chooseLevel } from '../src/ui/curve';
import { show } from '../src/ui/edit';
import { miles, whole } from '../src/ui/format';
import { CachedLayer } from '../src/ui/layer';
import { Band } from '../src/ui/page/band';
import { repaint } from '../src/ui/painters';
import { pausesAsSuggested, ride } from '../src/ui/store';
import { Overview } from '../src/ui/timeline/overview';
import { Timeline } from '../src/ui/timeline/timeline';
import { view } from '../src/ui/view';

/** Milliseconds for one frame on a screen with 60 Hz. */
const FRAME = 1000 / 60;

export function showLargeRide(openRide: OpenRide) {
  const host = document.querySelector<HTMLElement>('#large')!;
  miles.value = false;
  show(openRide, pausesAsSuggested(openRide));
  measureDrawing(host);
  allowGraphicsCard(false);
  host.replaceChildren();
  render(<LargeTimeline openRide={openRide} />, host);

  const { levels } = openRide.speed;
  const checkbox = document.querySelector<HTMLInputElement>('#levels')!;
  checkbox.disabled = false;
  checkbox.addEventListener('change', () => {
    openRide.speed.levels = checkbox.checked ? levels : levels.slice(0, 1);
    // Lets the checkbox change first, because the next frame can take long.
    setTimeout(repaint, 50);
  });
}

function LargeTimeline({ openRide }: { openRide: OpenRide }) {
  // The canvases are created in an effect of the band. It runs before this one.
  useEffect(() => allowGraphicsCard(true), []);
  return <Band openRide={openRide} label="Timeline of the 100-hour ride" />;
}

const { prototype: canvas } = HTMLCanvasElement;
const { getContext } = canvas;

/**
 * The graphics card would draw the canvases later, when the stopwatch has stopped already. Without
 * it, the time includes the whole drawing.
 */
function allowGraphicsCard(isAllowed: boolean) {
  const getSlowContext = function (this: HTMLCanvasElement, type: '2d', options?: object) {
    return getContext.call(this, type, { ...options, willReadFrequently: true });
  };
  canvas.getContext = isAllowed ? getContext : (getSlowContext as typeof getContext);
}

/** Puts a stopwatch around the painters, and shows the time for every frame below the timeline. */
function measureDrawing(host: HTMLElement) {
  /** Milliseconds for drawing in the current frame. Null before its first painter. */
  let duration: number | null = null;
  /** Whether the chart was painted in the current frame, and not only copied from the cache. */
  let isChartPainted = false;

  const { drawOn } = CachedLayer.prototype;
  CachedLayer.prototype.drawOn = function (target, version, paint) {
    drawOn.call(this, target, version, () => {
      isChartPainted = true;
      paint();
    });
  };

  for (const { prototype } of [Timeline, Overview]) {
    const { paint } = prototype;
    prototype.paint = function () {
      // A microtask runs after all painters of the frame.
      if (duration === null) queueMicrotask(finishFrame);
      const start = performance.now();
      paint.call(this as never);
      duration = (duration ?? 0) + performance.now() - start;
    };
  }

  const finishFrame = () => {
    showFrame(duration ?? 0, isChartPainted, host.clientWidth);
    duration = null;
    isChartPainted = false;
  };
}

function showFrame(duration: number, isChartPainted: boolean, width: number) {
  const time = document.querySelector('#drawing-time')!;
  const note = document.querySelector('#drawing-note')!;
  const bar = document.querySelector<HTMLElement>('#frame')!;
  time.textContent = `${duration < 99.5 ? duration.toFixed(1) : whole(duration)} ms`;
  const { drawn, all } = countPoints(width);
  note.textContent = isChartPainted
    ? `The curve was drawn with ${whole(drawn)} of ${whole(all)} points.`
    : 'Only the mark for the pointer was drawn. The chart comes from the cache.';
  // The time for one frame is in the middle of the bar.
  bar.style.setProperty('--share', String(Math.min(1, duration / FRAME / 2)));
}

/** The points of the curve in view: those of the current level, and all of them. */
function countPoints(width: number): { drawn: number; all: number } {
  const { length, speed } = ride.peek()!;
  const { level } = chooseLevel(speed.levels.length, (view.to - view.from) / width);
  const seconds = Math.min(view.to, length) - Math.max(view.from, 0);
  return { drawn: Math.ceil(seconds / 2 ** level), all: Math.ceil(seconds) };
}
