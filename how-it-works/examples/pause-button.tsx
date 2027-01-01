/** The reader can pause all drawings on the page. */

import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { isPaused } from '../drawing/playback';

export function PauseButton() {
  const toggle = () => {
    isPaused.value = !isPaused.value;
  };
  return (
    <button type="button" class="action" onClick={toggle}>
      {isPaused.value ? 'Unpause the drawings' : 'Pause the drawings'}
    </button>
  );
}

/** At the end of the page, for everybody who has forgotten to unpause the drawings. */
export function Reminder() {
  // With reduced motion, the drawings are paused from the beginning. Nobody has forgotten that.
  const haveMoved = useSignal(false);
  useEffect(() => {
    if (!isPaused.value) haveMoved.value = true;
  }, [isPaused.value]);
  if (!isPaused.value || !haveMoved.value) return null;
  return (
    <div class="live">
      <p>The drawings are still paused. Did you forget to unpause them?</p>
      <PauseButton />
    </div>
  );
}
