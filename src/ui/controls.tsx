import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { OpenRide } from '../engine/engine';
import { nudge } from './edit';
import { clock, parseClock } from './format';
import { setPace } from './stage';
import type { Piece } from './store';

const PATHS = {
  undo: 'M8 4.5 3.5 9 8 13.5M4 9h7.5a5 5 0 0 1 0 10H8',
  redo: 'm14 4.5 4.5 4.5-4.5 4.5M18 9h-7.5a5 5 0 0 0 0 10H14',
  minus: 'M5 11h12',
  plus: 'M5 11h12M11 5v12',
  open: 'M3.5 17V5.5h5l2 2.5h8V17z',
  close: 'm5.5 5.5 11 11M16.5 5.5l-11 11',
  grow: 'M12.5 4H18v5.5M18 4l-6 6M9.5 18H4v-5.5M4 18l6-6',
  shrink: 'M18 9.5h-5.5V4M12.5 9.5 18 4M4 12.5h5.5V18M9.5 12.5 4 18',
  bin: 'M4.5 6.2h13M8.6 6.2V4h4.8v2.2M6.3 6.2 7 18h8l.7-11.8M9.7 9.6v5M12.3 9.6v5',
  target: 'M11 2.5v4M11 15.5v4M2.5 11h4M15.5 11h4M11 6.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6z',
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg class="icon" viewBox="0 0 22 22" aria-hidden="true">
    <path
      d={PATHS[name]}
      fill="none"
      stroke="currentColor"
      stroke-width="1.9"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
);

/** Two states, one of them on. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: [T, ComponentChildren][];
  onChange(v: T): void;
}) {
  const name = useId();
  return (
    <fieldset class="choice">
      <legend class="unseen">{label}</legend>
      {options.map(([v, text]) => (
        <label key={v} class={v === value ? 'on' : ''}>
          <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

/** Runs once per press, and again and again while held. */
function useHold(act: () => void) {
  const latest = useRef(act),
    timer = useRef(0);
  latest.current = act;
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = 0;
  };
  useEffect(() => stop, []);
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button) return;
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      latest.current();
      let wait = 380;
      const again = () => {
        latest.current();
        wait = Math.max(28, Math.min(90, wait) * 0.97);
        timer.current = window.setTimeout(again, wait);
      };
      stop();
      timer.current = window.setTimeout(again, wait);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    // A click without a pointer comes from the keyboard.
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) latest.current();
    },
  };
}

/** One end of a pause as a time to type or to step by the second. */
export function TimeField({
  r,
  p,
  edge,
  label,
}: {
  r: OpenRide;
  p: Piece;
  edge: 'start' | 'end';
  label: string;
}) {
  const id = useId(),
    [text, setText] = useState<string | null>(null),
    t = p[edge];
  const move = (by: number) => {
    setPace(110);
    nudge(p.id, edge, t + by);
  };
  const done = () => {
    if (text === null) return;
    const v = parseClock(r, text, t);
    if (v !== null) nudge(p.id, edge, v);
    setText(null);
  };
  const less = useHold(() => move(-1)),
    more = useHold(() => move(1));
  return (
    <div class="time">
      <label for={id}>{label}</label>
      <div class="stepper">
        <button type="button" aria-label={`${label}: one second earlier`} {...less}>
          <Icon name="minus" />
        </button>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autocomplete="off"
          spellcheck={false}
          value={text ?? clock(r, t)}
          onFocus={e => e.currentTarget.select()}
          onInput={e => setText(e.currentTarget.value)}
          onBlur={done}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              done();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setText(null);
              e.stopPropagation();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              setText(null);
              move(e.key === 'ArrowUp' ? 1 : -1);
            }
          }}
        />
        <button type="button" aria-label={`${label}: one second later`} {...more}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}
