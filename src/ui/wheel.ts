/**
 * Decides whether a turn of the wheel means zooming or scrolling the page.
 *
 * Over the timeline and the map the wheel zooms. But while someone scrolls down the page, these can slide
 * under the pointer. The page then has to keep scrolling until it has come to rest and the pointer moves.
 */

let pointerMoved = 0, pageScrolled = -1, zoomed = -1e9;
const quiet = { capture: true, passive: true };
addEventListener('pointermove', e => { if (e.movementX || e.movementY) pointerMoved = e.timeStamp; }, quiet);
addEventListener('scroll', e => { if (e.target === document) pageScrolled = e.timeStamp; }, quiet);

const STEP = 0.0022, PINCH = 0.011;

/** The factor to zoom by, or null if the page should scroll. `spent` says that zooming out further is not possible. */
export function wheelFactor(e: WheelEvent, spent: boolean): number | null {
  const dy = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 400 : 1), pinch = e.ctrlKey || e.metaKey;
  if (!pinch) {
    if (pageScrolled > pointerMoved || e.timeStamp - pageScrolled < 200) return null;
    // At the outer limit the page takes over, but not in the middle of a movement.
    if (spent && dy > 0 && e.timeStamp - zoomed > 260) return null;
  }
  zoomed = e.timeStamp;
  return Math.exp(pinch ? Math.min(60, Math.max(-60, dy)) * PINCH : Math.min(240, Math.max(-240, dy)) * STEP);
}
