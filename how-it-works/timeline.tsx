/** The timeline of the app with the made-up ride, at the top of the page. */

import { effect } from '@preact/signals';
import { render } from 'preact';
import type { OpenRide } from '../src/engine/engine';
import { show } from '../src/ui/edit';
import { distance, hms } from '../src/ui/format';
import { Band } from '../src/ui/page/band';
import { pauses, pausesAsSuggested, pickAt, totals } from '../src/ui/store';
import { setView } from '../src/ui/view';
import { forgottenPart } from './engine/forgotten-part';
import { Road } from './examples/road';

export function startTimeline(openRide: OpenRide) {
  const host = document.querySelector('#timeline')!;
  show(openRide, pausesAsSuggested(openRide));
  host.replaceChildren();
  render(<Band openRide={openRide} />, host);
  selectForgottenPause(openRide);
  new Road(document.querySelector('#road')!);
  effect(() => showTotals(openRide));
}

function selectForgottenPause({ ride, t0 }: OpenRide) {
  const { source, pause } = forgottenPart(ride);
  pickAt(pauses.value.find(item => item.source === source)!.id);
  const space = (pause.end - pause.start) * 0.28;
  setView(pause.start - t0 - space, pause.end - t0 + space);
}

/** The numbers below the timeline. */
function showTotals({ stored }: OpenRide) {
  const { distance: metres, timer, elapsed } = totals.value!;
  const restored = metres - stored.distance;
  const sign = restored < 0 ? '−' : '+';
  setText('#distance', `${distance(metres)} km`);
  setText('#restored', `${sign}${distance(Math.abs(restored))} km`);
  setText('#moving', hms(timer));
  setText('#paused', hms(elapsed - timer));
}

function setText(selector: string, text: string) {
  document.querySelector(selector)!.textContent = text;
}
