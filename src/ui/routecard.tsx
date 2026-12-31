import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { OpenRide } from '../engine/engine';
import { Icon } from './controls';
import { inset, loose, RouteMap } from './map';
import { wide } from './stage';
import { totals } from './store';

const remembered = () => {
  try {
    return localStorage.getItem('unpause.streets') === 'on';
  } catch {
    return false;
  }
};
/** Off until the rider asks for it, because it loads something from outside. */
const streets = signal(remembered());
const state = signal<'off' | 'loading' | 'shown' | 'failed'>('off'),
  attempt = signal(0);

function setStreets(on: boolean) {
  streets.value = on;
  try {
    localStorage.setItem('unpause.streets', on ? 'on' : 'off');
  } catch {
    /* not remembered then */
  }
}

/** Puts the street map under the route while it is wanted. */
function useStreets(map: { current: RouteMap | null }, box: { current: HTMLDivElement | null }) {
  const on = streets.value;
  useEffect(() => {
    if (!on) {
      state.value = 'off';
      return;
    }
    let gone = false;
    const settle = (s: 'shown' | 'failed') => {
      if (gone) return;
      state.value = s;
      if (s === 'failed') map.current?.setBackdrop(null);
    };
    state.value = 'loading';
    import('./backdrop')
      .then(({ streetMap }) => {
        if (!gone) map.current?.setBackdrop(streetMap(box.current!, settle));
      })
      .catch(() => settle('failed'));
    return () => {
      gone = true;
      map.current?.setBackdrop(null);
    };
  }, [on, attempt.value]);
}

export function RouteCard({ r }: { r: OpenRide }) {
  const box = useRef<HTMLDivElement>(null),
    map = useRef<RouteMap | null>(null),
    t = totals.value,
    big = wide.value;
  useEffect(() => {
    map.current = new RouteMap(box.current!);
    return () => {
      map.current?.destroy();
      map.current = null;
    };
  }, []);
  useStreets(map, box);
  useEffect(() => {
    if (!big) return;
    // The page behind stands still and cannot be reached with the keyboard. Escape leads back.
    const behind = [
      ...document.querySelectorAll<HTMLElement>(
        '.editor > :not(.band, .lower), .lower > :not(.route, .picked)',
      ),
    ];
    for (const el of behind) el.inert = true;
    const y = scrollY,
      key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          wide.value = false;
        }
      };
    document.documentElement.classList.add('wide');
    addEventListener('keydown', key, true);
    return () => {
      for (const el of behind) el.inert = false;
      document.documentElement.classList.remove('wide');
      removeEventListener('keydown', key, true);
      scrollTo(0, y);
    };
  }, [big]);
  const back = t && t.distance - r.stored.distance > 5;
  return (
    <figure class="route">
      {big && <h1 class="unseen">The route on a large map</h1>}
      <div class="mapbox" style={{ '--sheet': `${inset.value.bottom}px` }}>
        <div
          class="map"
          ref={box}
          tabIndex={0}
          role="group"
          aria-label="Map of the route. Arrow keys move, plus and minus zoom, zero goes back to the part the timeline shows."
        />
        <div class="mapbar">
          <button
            type="button"
            aria-label="Zoom into the map"
            title="Zoom in"
            onClick={() => map.current?.zoom(2)}
          >
            <Icon name="plus" />
          </button>
          <button
            type="button"
            aria-label="Zoom out of the map"
            title="Zoom out"
            onClick={() => map.current?.zoom(0.5)}
          >
            <Icon name="minus" />
          </button>
          <button
            type="button"
            aria-label={big ? 'Make the map small again' : 'Make the map fill the page'}
            title={big ? 'Smaller' : 'Larger'}
            aria-pressed={big}
            onClick={() => {
              wide.value = !big;
            }}
          >
            <Icon name={big ? 'shrink' : 'grow'} />
          </button>
          {loose.value && (
            <button
              type="button"
              aria-label="Back to the part the timeline shows"
              title="Back to the timeline"
              onClick={() => map.current?.rejoin()}
            >
              <Icon name="target" />
            </button>
          )}
        </div>
        <button
          type="button"
          class="streets"
          onClick={() => {
            if (state.value === 'failed') attempt.value++;
            else setStreets(!streets.value);
          }}
        >
          {state.value === 'loading'
            ? 'Loading map'
            : streets.value && state.value !== 'failed'
              ? 'Hide street map'
              : 'Show street map'}
        </button>
        {streets.value && state.value !== 'failed' && (
          <p class="credit">
            <a href="https://openfreemap.org" target="_blank" rel="noopener">
              OpenFreeMap
            </a>{' '}
            <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">
              © OpenMapTiles
            </a>{' '}
            Data from{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
              OpenStreetMap
            </a>
          </p>
        )}
      </div>
      {state.value === 'failed' && (
        <p class="note" role="alert">
          The street map could not be loaded. The route works without it.
        </p>
      )}
      {!streets.value && (
        <p class="note">
          The street map comes from OpenFreeMap. Its server then learns which area you look at, but
          never gets the ride.
        </p>
      )}
      <figcaption>
        {back ? 'Yellow is what you rode while paused. ' : ''}If a pause ends in another place than
        it began, a dashed line joins the two.
      </figcaption>
    </figure>
  );
}
