/** A card for the pause or the stop that was clicked on the timeline or the map. */

import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Stop } from '../../core/pauses';
import type { OpenRide } from '../../engine/engine';
import { when, words } from '../format';
import { covered } from '../map/camera';
import { wide } from '../stage';
import {
  forgotten,
  mainGroups,
  pauseOver,
  pauses,
  type EditablePause,
  picked,
  selected,
  stops,
} from '../store';
import { Icon } from './controls';
import { GroupCard } from './group-card';
import { PauseEnds, RemoveButton } from './pause-row';
import { StopSwitch } from './stops';

export function PickedCard({ openRide }: { openRide: OpenRide }) {
  const card = useRef<HTMLElement>(null);
  const pause = pauses.value.find(({ id }) => id === selected.value);
  const group = pause && forgotten.value.find(({ source }) => source === pause.source);
  const pickedStop = picked.value?.stop;
  const stop = pickedStop ?? (pause && stops.value.find(item => pauseOver(item) === pause));

  const isAnythingPicked = pause !== undefined || Boolean(pickedStop);
  // The groups at the top of the page are always visible. Over the large map, every selected pause
  // gets a card.
  const isVisibleElsewhere = group !== undefined && mainGroups.value.includes(group);
  const isNeeded = wide.value || (picked.value !== null && !isVisibleElsewhere);
  const isShown = isAnythingPicked && isNeeded;
  useCoveredMap(card, isShown && wide.value);
  if (!isShown) return null;

  const close = () => {
    selected.value = null;
    picked.value = null;
  };
  return (
    <section class="picked" ref={card} aria-label="Picked on the map or the timeline">
      <button type="button" class="shut" aria-label="Close" title="Close" onClick={close}>
        <Icon name="close" />
      </button>
      {group ? (
        <GroupCard openRide={openRide} group={group} />
      ) : stop ? (
        <StopCard openRide={openRide} stop={stop} />
      ) : (
        <PauseCard openRide={openRide} pause={pause!} />
      )}
    </section>
  );
}

function StopCard({ openRide, stop }: { openRide: OpenRide; stop: Stop }) {
  const pause = pauseOver(stop);
  return (
    <section class="found">
      <h2>Long stop, {when(openRide, stop.start, false)}</h2>
      <p>
        {pause
          ? `Paused for ${words(pause.end - pause.start)}.`
          : `You stood for ${words(stop.end - stop.start)} and the timer ran on.`}
      </p>
      <p>
        <StopSwitch openRide={openRide} stop={stop} pause={pause} />
      </p>
      {pause && <PauseEnds openRide={openRide} pause={pause} />}
    </section>
  );
}

function PauseCard({ openRide, pause }: { openRide: OpenRide; pause: EditablePause }) {
  return (
    <section class="found">
      <h2>Pause, {when(openRide, pause.start, false)}</h2>
      <p>
        {words(pause.end - pause.start)}
        {pause.open && ', to the end of the ride'}
      </p>
      <PauseEnds openRide={openRide} pause={pause}>
        <RemoveButton pause={pause} />
      </PauseEnds>
    </section>
  );
}

/** Tells the map which part of it is covered by the card. */
function useCoveredMap(card: RefObject<HTMLElement | null>, isOverMap: boolean) {
  useLayoutEffect(() => {
    if (!isOverMap) return;
    const measure = () => {
      const { width, height, right } = card.current!.getBoundingClientRect();
      const isAtBottom = width > innerWidth * 0.9;
      covered.value = isAtBottom ? { left: 0, bottom: height } : { left: right, bottom: 0 };
    };
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(card.current!);
    return () => {
      resizeObserver.disconnect();
      covered.value = { left: 0, bottom: 0 };
    };
  }, [isOverMap]);
}
