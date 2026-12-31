/** The button that saves the repaired ride, and the dialog that follows. */

import { useEffect, useRef } from 'preact/hooks';
import type { OpenRide } from '../../engine/engine';
import { reach } from '../format';
import { save, saved, saveProblem, saving } from '../save';
import { changed, totals } from '../store';
import { ArrowUp } from './sign';

export function SaveBar() {
  if (!changed.value) return null;
  return (
    <div class="savebar">
      {saveProblem.value && <p role="alert">{saveProblem.value}</p>}
      <button type="button" class="save" disabled={saving.value} onClick={() => void save()}>
        Save repaired ride
      </button>
    </div>
  );
}

interface SavedDialogProps {
  openRide: OpenRide;
  onLeave(): void;
}

export function SavedDialog({ openRide, onLeave }: SavedDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const file = saved.value;
  useEffect(() => {
    if (file) dialog.current?.showModal();
    else dialog.current?.close();
  }, [file]);

  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      class="saved"
      aria-labelledby="saved"
      onClose={() => {
        saved.value = null;
      }}
      onClick={event => {
        const isOutside = event.target === dialog.current;
        if (isOutside) close();
      }}
    >
      {file && (
        <div>
          <SavedSign openRide={openRide} />
          <h2 id="saved">{file.how === 'shared' ? 'Ride handed over' : 'Ride saved'}</h2>
          <p>
            <b class="file">{file.name}</b>
          </p>
          <NextSteps isMadeUp={openRide.madeUp} />
          <p class="actions">
            <button type="button" class="soft strong" onClick={close}>
              Done
            </button>
            <button
              type="button"
              class="soft"
              onClick={() => {
                close();
                onLeave();
              }}
            >
              Repair another ride
            </button>
          </p>
        </div>
      )}
    </dialog>
  );
}

/** The sign with the distance that came back. */
function SavedSign({ openRide }: { openRide: OpenRide }) {
  const metres = (totals.value?.distance ?? 0) - openRide.stored.distance;
  return (
    <div class="sign small" aria-hidden="true">
      <span class="to">
        <ArrowUp />
        {metres > 5 && reach(metres).replace('\u00a0', ' ')}
      </span>
      <span class="from">
        <span class="struck">Pause</span>
      </span>
    </div>
  );
}

function NextSteps({ isMadeUp }: { isMadeUp: boolean }) {
  if (isMadeUp) return <p>This ride is made up, so better not upload it anywhere.</p>;
  return (
    <>
      <p>To replace the ride online:</p>
      <ol>
        <li>
          Delete the old one from Strava or wherever you keep it. Otherwise the new file is refused
          as a duplicate.
        </li>
        <li>Upload the repaired .fit file.</li>
      </ol>
    </>
  );
}
