/**
 * Decides whether the wheel zooms or scrolls the page. Over the timeline and the map it zooms. But
 * when someone scrolls down the page, these can move under the pointer. Then the page keeps
 * scrolling until it stands still and the pointer has moved.
 */

import { clamp } from './motion';

let lastPointerMove = 0;
let lastPageScroll = -1;
const options = { capture: true, passive: true };

addEventListener(
  'pointermove',
  event => {
    // Browsers also send this event if the page has moved and not the pointer.
    if (event.movementX || event.movementY) lastPointerMove = event.timeStamp;
  },
  options,
);
addEventListener(
  'scroll',
  event => {
    if (event.target === document) lastPageScroll = event.timeStamp;
  },
  options,
);

/** Returns the factor to zoom by, or null if the page should scroll. */
export function wheelFactor(event: WheelEvent): number | null {
  // Browsers report a pinch on a trackpad as a wheel event with the Ctrl key.
  const isPinch = event.ctrlKey || event.metaKey;
  const isPageScrolling =
    lastPageScroll > lastPointerMove || event.timeStamp - lastPageScroll < 200;
  if (isPageScrolling && !isPinch) return null;

  const pixels = event.deltaY * pixelsPerUnit(event);
  return Math.exp(isPinch ? clamp(pixels, -60, 60) * 0.011 : clamp(pixels, -240, 240) * 0.0022);
}

/** The browser reports how far the wheel was turned in pixels, lines or pages. */
function pixelsPerUnit({ deltaMode }: WheelEvent): number {
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) return 24;
  return deltaMode === WheelEvent.DOM_DELTA_PAGE ? 400 : 1;
}
