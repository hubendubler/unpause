/** Small controls that several parts of the page use. */

import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';

const ICONS = {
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

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg class="icon" viewBox="0 0 22 22" aria-hidden="true">
      <path
        d={ICONS[name]}
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T | null;
  options: [value: T, text: string][];
  onChange(value: T): void;
}

/** Radio buttons that look like a switch. */
export function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset class="choice">
      <legend class="unseen">{label}</legend>
      {options.map(([option, text]) => (
        <label key={option} class={option === value ? 'on' : ''}>
          <input
            type="radio"
            name={name}
            checked={option === value}
            onChange={() => onChange(option)}
          />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

interface FoldProps {
  title: ComponentChildren;
  /** Whether the section is open at the beginning. */
  open?: boolean;
  children: ComponentChildren;
}

/** A section that can be opened and closed. */
export function Fold({ title, open, children }: FoldProps) {
  return (
    <details class="fold" open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}
