/** Explains why a file could not be opened. */

import { type Problem, problem } from '../store';

const TEXTS: Record<Problem, (name: string, detail?: string) => [title: string, help: string]> = {
  'not-fit': name => [
    `${name} is not a FIT file`,
    /\.(zip|gz)$/i.test(name)
      ? 'Unpack it first, then open the .fit file inside.'
      : 'Export the ride as a .fit file from the Wahoo app.',
  ],
  damaged: name => [
    `${name} is damaged`,
    'Part of the file is missing or was changed on the way. Export the ride again.',
  ],
  chained: name => [
    `${name} holds several rides`,
    'Unpause opens files with one ride. Export the ride on its own.',
  ],
  unsupported: name => [
    `${name} cannot be read yet`,
    'Its contents are laid out differently from the Wahoo files this page knows. Keep the original, nothing was changed.',
  ],
  'no-ride': name => [
    `${name} holds no ride`,
    'It may be a route or a settings file. Pick a recorded ride.',
  ],
  'other-device': name => [
    `${name} was not recorded by a Wahoo`,
    'Other devices record nothing while paused, so there is nothing to bring back.',
  ],
  unknown: (name, detail) => [
    `${name} could not be opened`,
    detail ? `The reason given: ${detail}` : 'Try exporting it again.',
  ],
};

export function ProblemNote() {
  if (!problem.value) return null;
  const { kind, name, detail } = problem.value;
  const [title, help] = TEXTS[kind](name, detail);
  return (
    <div class="problem" role="alert">
      <p>
        <strong>{title}.</strong> {help}
      </p>
      <button
        type="button"
        class="plain"
        onClick={() => {
          problem.value = null;
        }}
      >
        Close
      </button>
    </div>
  );
}
