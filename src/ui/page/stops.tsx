/** Long stops during which the timer was running. Each of them can be paused with one click. */

import type { Stop } from '../../core/pauses';
import type { OpenRide } from '../../engine/engine';
import { add, release } from '../edit';
import { when, words } from '../format';
import { interrupt } from '../presentation';
import { lead, pauseOver, type EditablePause, picked, selected, stops } from '../store';
import { showAll, showAround } from '../view';
import { Fold } from './controls';
import { countOf } from './finding';
import { formatRange, PauseEnds, showPause } from './pause-row';

export function Stops({ openRide }: { openRide: OpenRide }) {
  const all = stops.value;
  const duration = all.reduce((sum, { start, end }) => sum + end - start, 0);
  const title = (
    <>
      {countOf(all.length, 'One long stop', 'long stops')} with the timer running{' '}
      <span class="long">{words(duration)}</span>
    </>
  );
  return (
    <Fold open={lead.value === 'stops'} title={title}>
      {all.length > 1 && <PauseAllButton />}
      <ul class="rows">
        {all.map(stop => (
          <StopRow key={stop.start} openRide={openRide} stop={stop} />
        ))}
      </ul>
    </Fold>
  );
}

function PauseAllButton() {
  const unpaused = stops.value.filter(stop => !pauseOver(stop));
  const pauseAll = () => {
    interrupt();
    add(...unpaused);
    selected.value = null;
    showAll();
  };
  return (
    <p class="act">
      <button type="button" class="soft" disabled={!unpaused.length} onClick={pauseAll}>
        {unpaused.length ? `Pause all ${unpaused.length}` : 'All paused'}
      </button>
    </p>
  );
}

function StopRow({ openRide, stop }: { openRide: OpenRide; stop: Stop }) {
  const pause = pauseOver(stop);
  const isOpen = pause !== undefined && selected.value === pause.id;
  const { start, end } = pause ?? stop;
  const show = () => {
    if (pause) {
      showPause(openRide, pause);
      return;
    }
    interrupt();
    selected.value = null;
    picked.value = null;
    showAround(start - openRide.t0, end - openRide.t0);
  };
  return (
    <li class={isOpen ? 'row open' : 'row'}>
      <button type="button" class="head" onClick={show}>
        <span>{formatRange(openRide, start, end)}</span>
        <span class="long">{words(end - start)}</span>
      </button>
      <StopSwitch openRide={openRide} stop={stop} pause={pause} />
      {isOpen && <PauseEnds openRide={openRide} pause={pause} />}
    </li>
  );
}

interface StopSwitchProps {
  openRide: OpenRide;
  stop: Stop;
  /** The pause that covers the stop. */
  pause: EditablePause | undefined;
}

export function StopSwitch({ openRide, stop, pause }: StopSwitchProps) {
  return (
    <button
      type="button"
      class={pause ? 'soft strong' : 'soft'}
      aria-pressed={pause !== undefined}
      aria-label={`Pause at ${when(openRide, stop.start)}`}
      onClick={event => {
        interrupt();
        if (pause) release(stop);
        else showPause(openRide, add(stop), event.currentTarget);
      }}
    >
      {pause ? 'Paused' : 'Pause'}
    </button>
  );
}
