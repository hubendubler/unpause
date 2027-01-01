/** A pause in a list, with fields for both of its ends. */

import type { ComponentChildren } from 'preact';
import type { OpenRide } from '../../engine/engine';
import { remove } from '../edit';
import { when, words } from '../format';
import { interrupt } from '../presentation';
import { adding, type EditablePause, picked, selected } from '../store';
import { showAround } from '../view';
import { TimeField } from './time-field';

const DAY = 86400;

/** Selects a pause and shows it on the timeline. */
export function showPause(openRide: OpenRide, pause: EditablePause, clickedElement?: Element) {
  interrupt();
  adding.value = false;
  selected.value = pause.id;
  // The card stays open if the click was inside of it. Otherwise the pause opens in its list.
  if (!clickedElement?.closest('.picked')) picked.value = null;
  showAround(pause.start - openRide.t0, pause.end - openRide.t0);
}

/** 09:57:10 to 10:05:51 */
export function formatRange(openRide: OpenRide, start: number, end: number): string {
  const endText = when(openRide, end);
  const isShort = end - start < DAY;
  // The weekday is only repeated if the range is longer than a day.
  return `${when(openRide, start)} to ${isShort ? endText.split(' ').pop() : endText}`;
}

export function PauseRow({ openRide, pause }: { openRide: OpenRide; pause: EditablePause }) {
  const isOpen = selected.value === pause.id;
  return (
    <li class={isOpen ? 'row open' : 'row'}>
      <button
        type="button"
        class="head"
        aria-expanded={isOpen}
        onClick={event => {
          if (isOpen) selected.value = null;
          else showPause(openRide, pause, event.currentTarget);
        }}
      >
        <span>
          {pause.open
            ? `${when(openRide, pause.start)} to the end of the ride`
            : formatRange(openRide, pause.start, pause.end)}
        </span>
        <span class="long">{words(pause.end - pause.start)}</span>
      </button>
      {isOpen && (
        <PauseEnds openRide={openRide} pause={pause}>
          <RemoveButton pause={pause} />
        </PauseEnds>
      )}
    </li>
  );
}

interface PauseEndsProps {
  openRide: OpenRide;
  pause: EditablePause;
  children?: ComponentChildren;
}

export function PauseEnds({ openRide, pause, children }: PauseEndsProps) {
  return (
    <div class="edit">
      <TimeField openRide={openRide} pause={pause} edge="start" label="Stopped at" />
      {!pause.open && <TimeField openRide={openRide} pause={pause} edge="end" label="Rode on at" />}
      {children}
    </div>
  );
}

export function RemoveButton({ pause }: { pause: EditablePause }) {
  return (
    <button type="button" class="plain" onClick={() => remove(pause.id)}>
      Remove this pause
    </button>
  );
}
