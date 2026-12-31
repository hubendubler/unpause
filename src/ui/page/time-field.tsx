/**
 * The time at one end of a pause. It can be typed, or changed by single seconds with two buttons.
 */

import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { OpenRide } from '../../engine/engine';
import { nudge } from '../edit';
import { clock, parseClock } from '../format';
import type { Edge } from '../pause-drag';
import { setNextDuration } from '../stage';
import type { EditablePause } from '../store';
import { Icon } from './controls';

interface TimeFieldProps {
  openRide: OpenRide;
  pause: EditablePause;
  edge: Edge;
  label: string;
}

export function TimeField({ openRide, pause, edge, label }: TimeFieldProps) {
  const id = useId();
  /** What the rider is typing, or null if the field shows the time of the pause. */
  const [typed, setTyped] = useState<string | null>(null);
  const time = pause[edge];

  const moveBy = (seconds: number) => {
    setNextDuration(110);
    nudge(pause.id, edge, time + seconds);
  };
  const earlier = useRepeatedPress(() => moveBy(-1));
  const later = useRepeatedPress(() => moveBy(1));

  const applyTyped = () => {
    if (typed === null) return;
    const newTime = parseClock(openRide, typed, time);
    if (newTime !== null) nudge(pause.id, edge, newTime);
    setTyped(null);
  };

  const onKeyDown = (event: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    switch (event.key) {
      case 'Enter':
        applyTyped();
        event.currentTarget.blur();
        break;
      case 'Escape':
        setTyped(null);
        event.stopPropagation();
        break;
      case 'ArrowUp':
      case 'ArrowDown':
        event.preventDefault();
        setTyped(null);
        moveBy(event.key === 'ArrowUp' ? 1 : -1);
        break;
    }
  };

  return (
    <div class="time">
      <label for={id}>{label}</label>
      <div class="stepper">
        <button type="button" aria-label={`${label}: one second earlier`} {...earlier}>
          <Icon name="minus" />
        </button>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autocomplete="off"
          spellcheck={false}
          value={typed ?? clock(openRide, time)}
          onFocus={event => event.currentTarget.select()}
          onInput={event => setTyped(event.currentTarget.value)}
          onBlur={applyTyped}
          onKeyDown={onKeyDown}
        />
        <button type="button" aria-label={`${label}: one second later`} {...later}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}

const FIRST_REPEAT = 380;
const SLOWEST_REPEAT = 90;
const FASTEST_REPEAT = 28;

/**
 * Event handlers for a button that repeats its action, faster and faster, while it is held down.
 */
function useRepeatedPress(action: () => void) {
  // The timer has to call the latest version of the action, because every change of the time
  // creates a new one.
  const latestAction = useRef(action);
  latestAction.current = action;
  const timer = useRef(0);
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = 0;
  };
  useEffect(() => stop, []);

  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button) return;
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      latestAction.current();
      let wait = FIRST_REPEAT;
      const repeat = () => {
        latestAction.current();
        wait = Math.max(FASTEST_REPEAT, Math.min(SLOWEST_REPEAT, wait) * 0.97);
        timer.current = window.setTimeout(repeat, wait);
      };
      stop();
      timer.current = window.setTimeout(repeat, wait);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    onClick: (event: MouseEvent) => {
      const isFromKeyboard = event.detail === 0;
      if (isFromKeyboard) latestAction.current();
    },
  };
}
