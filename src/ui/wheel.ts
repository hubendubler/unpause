/**
 * Decides whether a turn of the wheel means zooming or scrolling the page.
 *
 * Over the timeline and the map the wheel zooms, and never scrolls the page, not even where zooming ends.
 * But while someone scrolls down the page, these can slide under the pointer. The page then has to keep
 * scrolling until it has come to rest and the pointer moves.
 */

let pointerMoved = 0,
  pageScrolled = -1;
const quiet = { capture: true, passive: true };
addEventListener(
  'pointermove',
  e => {
    if (e.movementX || e.movementY) pointerMoved = e.timeStamp;
  },
  quiet,
);
addEventListener(
  'scroll',
  e => {
    if (e.target === document) pageScrolled = e.timeStamp;
  },
  quiet,
);

const STEP = 0.0022,
  PINCH = 0.011;

/** The factor to zoom by, or null while the page is being scrolled. */
export function wheelFactor(e: WheelEvent): number | null {
  const dy = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 400 : 1),
    pinch = e.ctrlKey || e.metaKey;
  if (!pinch && (pageScrolled > pointerMoved || e.timeStamp - pageScrolled < 200)) return null;
  return Math.exp(
    pinch ? Math.min(60, Math.max(-60, dy)) * PINCH : Math.min(240, Math.max(-240, dy)) * STEP,
  );
}
