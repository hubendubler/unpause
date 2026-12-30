/** What happens when a ride opens: the whole ride, then the forgotten pause, then its repair. */

import { batch } from '@preact/signals';
import type { OpenRide } from '../engine/engine';
import { engine } from '../engine/client';
import { animate, stillness } from './motion';
import { focus, setPace, wide } from './stage';
import { lead, mainGroups, opening, pauses, problem, read, recordedPieces, ride, selected, show, suggestedPieces } from './store';

let finish: (() => void) | null = null;
/** Any touch ends the show: the result appears at once and the view stays under the finger. */
export function interrupt() { finish?.(); }

function after(ms: number, then: () => void): () => void {
  let t0 = -1;
  return animate(now => { if (t0 < 0) t0 = now; if (now - t0 < ms) return true; then(); return false; });
}

function present(r: OpenRide) {
  finish?.();
  wide.value = false;
  const repaired = suggestedPieces(r), still = stillness();
  // In one step, so that the stage starts from the recording and not from the repair.
  const first = batch(() => {
    show(r, repaired);
    const src = lead.value === 'ridden' ? mainGroups.value[0]?.src : undefined;
    if (src !== undefined && !still) show(r, recordedPieces(r));
    return src;
  });
  if (first === undefined) return;
  const p = r.ride.recorded[first], look = (ms: number) => focus(p.start - r.t0, p.end - r.t0, ms);
  const pick = () => { selected.value = pauses.value.find(q => q.src === first)?.id ?? null; };
  if (still) { look(0); pick(); return; }

  let stop = () => {};
  finish = () => { finish = null; stop(); setPace(200); pauses.value = repaired; pick(); };
  stop = after(900, () => {
    look(1100);
    stop = after(1250, () => {
      setPace(1300);
      pauses.value = repaired;
      stop = after(1300, () => { finish = null; pick(); });
    });
  });
}

/** Changes the page. Where the browser can, the road widens into the timeline. */
function turn(change: () => void) {
  if (!document.startViewTransition || stillness()) { change(); return; }
  document.startViewTransition(async () => { change(); await new Promise(r => setTimeout(r)); });
}

export async function openFile(file: File) {
  const r = await read(file);
  if (r) turn(() => { present(r); scrollTo(0, 0); });
}

export async function openSample() {
  opening.value = 'sample';
  try { const r = await engine.sample(); turn(() => { present(r); scrollTo(0, 0); }); }
  catch (e) { problem.value = { name: 'The sample ride', kind: 'unknown', detail: (e as Error).message }; }
  finally { opening.value = null; }
}

export function leave() {
  finish?.();
  wide.value = false;
  turn(() => { ride.value = null; problem.value = null; scrollTo(0, 0); });
}
