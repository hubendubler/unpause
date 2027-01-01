/** The opening picture, with the distance above it. */

import { OpenerDrawing, type Status } from './opener-drawing';

const NOTES: Record<Status, string> = {
  counting: 'recorded',
  paused: 'recording paused',
  recorded: 'recorded',
  improving: 'repaired',
  repaired: 'repaired',
};

export function startOpener() {
  const host = document.querySelector('#opener')!;
  const number = document.querySelector<HTMLElement>('#opener-distance')!;
  const note = document.querySelector<HTMLElement>('#opener-note')!;
  const opener = new OpenerDrawing(host.querySelector('canvas')!, host.querySelector('button')!);
  opener.onDistance = (kilometres, status) => {
    number.textContent = `${kilometres.toFixed(status === 'counting' ? 1 : 2)} km`;
    note.textContent = NOTES[status];
    number.parentElement!.dataset.status = status;
  };
}
