/** The page for an open ride. */

import { effect } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { OpenRide } from '../../engine/engine';
import { day, miles } from '../format';
import { outputName, prepareFile } from '../save';
import { wide } from '../stage';
import { changed, dragging, pauses } from '../store';
import { Band } from './band';
import { Icon } from './controls';
import { chooseFile } from './files';
import { describeFinding } from './finding';
import { Lists, MainGroups } from './lists';
import { PickedCard } from './picked-card';
import { ProblemNote } from './problem';
import { RouteCard } from './route-card';
import { SaveBar, SavedDialog } from './save-bar';
import { PauseSign } from './sign';
import { Stats } from './stats';

/** Fewer positions than this do not make a route. */
const MIN_ROUTE_POINTS = 20;

export function Editor({ openRide, onLeave }: { openRide: OpenRide; onLeave(): void }) {
  // The text describes the ride as it was opened. It does not change while the pauses are edited.
  const { title, text } = useMemo(() => describeFinding(openRide), [openRide, miles.value]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [openRide]);
  usePreparedFile();
  return (
    <main class={wide.value ? 'editor wide' : 'editor'}>
      <Header openRide={openRide} onLeave={onLeave} />
      <ProblemNote />
      <div class="top">
        <div class="finding">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <p>{text}</p>
        </div>
        <SaveBar />
      </div>
      <Stats openRide={openRide} />
      <Band openRide={openRide} />
      <div class="lower">
        <MainGroups openRide={openRide} />
        {openRide.route.points > MIN_ROUTE_POINTS && (
          <RouteCard key={openRide.name + openRide.t0} openRide={openRide} />
        )}
        <PickedCard openRide={openRide} />
        <Lists openRide={openRide} />
        <Footer />
      </div>
      <SavedDialog openRide={openRide} onLeave={onLeave} />
    </main>
  );
}

function Header({ openRide, onLeave }: { openRide: OpenRide; onLeave(): void }) {
  return (
    <header class="bar">
      <button type="button" class="home" onClick={onLeave}>
        <PauseSign />
        <span class="unseen">Unpause, back to the start</span>
      </button>
      <p class="ride">
        <b>{openRide.madeUp ? 'Made-up ride' : openRide.name}</b>
        <span>{day(openRide)}</span>
      </p>
      <button type="button" class="soft" onClick={chooseFile}>
        <Icon name="open" />
        <span>Open another ride</span>
      </button>
    </header>
  );
}

function Footer() {
  return (
    <footer>
      <p>
        The ride never leaves this device. The saved file is {outputName()}; the original stays as
        it is.
      </p>
      <p>Restored distance, climbing and calories are estimates based on the rest of the ride.</p>
      <p>Unpause is not affiliated with Wahoo Fitness or Strava.</p>
    </footer>
  );
}

/** Creates the repaired file as soon as nothing was edited for a moment. Saving is then instant. */
function usePreparedFile() {
  useEffect(() => {
    let timer = 0;
    const stop = effect(() => {
      void pauses.value; // the effect also runs again when the pauses change
      clearTimeout(timer);
      if (dragging.value) return;
      timer = window.setTimeout(() => {
        // If this fails, saving will fail as well and show the reason.
        if (changed.peek()) prepareFile().catch(() => {});
      }, 700);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
}
