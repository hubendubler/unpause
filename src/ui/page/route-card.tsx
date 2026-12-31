/** The map of the route with its buttons, and the switch for the street map. */

import { signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { OpenRide } from '../../engine/engine';
import { covered, detached } from '../map/camera';
import { RouteMap } from '../map/route-map';
import { readSetting, writeSetting } from '../settings';
import { wide } from '../stage';
import { totals } from '../store';
import { Icon } from './controls';

/** Off until the rider switches it on, because the tiles come from another server. */
const usesStreetMap = signal(readSetting('streets') === 'on');
const streetMapState = signal<'off' | 'loading' | 'shown' | 'failed'>('off');
/** Increased to try again after the street map could not be loaded. */
const attempt = signal(0);

function toggleStreetMap() {
  if (streetMapState.value === 'failed') {
    attempt.value++;
    return;
  }
  usesStreetMap.value = !usesStreetMap.value;
  writeSetting('streets', usesStreetMap.value ? 'on' : 'off');
}

export function RouteCard({ openRide }: { openRide: OpenRide }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<RouteMap | null>(null);
  useEffect(() => {
    map.current = new RouteMap(box.current!);
    return () => {
      map.current?.destroy();
      map.current = null;
    };
  }, []);
  useStreetMap(map, box);
  useLargeMap();

  const isLarge = wide.value;
  const hasRestored = totals.value && totals.value.distance - openRide.stored.distance > 5;
  return (
    <figure class="route">
      {isLarge && <h1 class="unseen">The route on a large map</h1>}
      <div class="mapbox" style={{ '--sheet': `${covered.value.bottom}px` }}>
        <div
          class="map"
          ref={box}
          tabIndex={0}
          role="group"
          aria-label="Map of the route. Arrow keys move, plus and minus zoom, zero goes back to the part the timeline shows."
        />
        <MapButtons map={map} />
        <StreetMapSwitch />
      </div>
      {streetMapState.value === 'failed' && (
        <p class="note" role="alert">
          The street map could not be loaded. The route works without it.
        </p>
      )}
      {!usesStreetMap.value && (
        <p class="note">
          The street map comes from OpenFreeMap. Its server then learns which area you look at, but
          never gets the ride.
        </p>
      )}
      <figcaption>
        {hasRestored && 'Yellow is what you rode while paused. '}
        If a pause ends in another place than it began, a dashed line joins the two.
      </figcaption>
    </figure>
  );
}

function MapButtons({ map }: { map: RefObject<RouteMap | null> }) {
  const isLarge = wide.value;
  return (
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
        aria-label={isLarge ? 'Make the map small again' : 'Make the map fill the page'}
        title={isLarge ? 'Smaller' : 'Larger'}
        aria-pressed={isLarge}
        onClick={() => {
          wide.value = !isLarge;
        }}
      >
        <Icon name={isLarge ? 'shrink' : 'grow'} />
      </button>
      {detached.value && (
        <button
          type="button"
          aria-label="Back to the part the timeline shows"
          title="Back to the timeline"
          onClick={() => map.current?.followTimeline()}
        >
          <Icon name="target" />
        </button>
      )}
    </div>
  );
}

function StreetMapSwitch() {
  const isShown = usesStreetMap.value && streetMapState.value !== 'failed';
  let text = isShown ? 'Hide street map' : 'Show street map';
  if (streetMapState.value === 'loading') text = 'Loading map';
  return (
    <>
      <button type="button" class="streets" onClick={toggleStreetMap}>
        {text}
      </button>
      {isShown && (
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
    </>
  );
}

/** Loads the street map while it is switched on. */
function useStreetMap(map: RefObject<RouteMap | null>, box: RefObject<HTMLDivElement | null>) {
  const isOn = usesStreetMap.value;
  useEffect(() => {
    if (!isOn) {
      streetMapState.value = 'off';
      return;
    }
    let isCancelled = false;
    const onState = (state: 'shown' | 'failed') => {
      if (isCancelled) return;
      streetMapState.value = state;
      if (state === 'failed') map.current?.setStreetMap(null);
    };
    streetMapState.value = 'loading';
    import('../map/street-map')
      .then(({ createStreetMap }) => {
        if (!isCancelled) map.current?.setStreetMap(createStreetMap(box.current!, onState));
      })
      .catch(() => onState('failed'));
    return () => {
      isCancelled = true;
      map.current?.setStreetMap(null);
    };
  }, [isOn, attempt.value]);
}

/**
 * While the map fills the page, everything behind it is out of reach. The Escape key makes the map
 * small again.
 */
function useLargeMap() {
  const isLarge = wide.value;
  useEffect(() => {
    if (!isLarge) return;
    const behind = document.querySelectorAll<HTMLElement>(
      '.editor > :not(.band, .lower), .lower > :not(.route, .picked)',
    );
    for (const element of behind) element.inert = true;
    const scrollPosition = scrollY;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      wide.value = false;
    };
    document.documentElement.classList.add('wide');
    addEventListener('keydown', onKeyDown, true);
    return () => {
      for (const element of behind) element.inert = false;
      document.documentElement.classList.remove('wide');
      removeEventListener('keydown', onKeyDown, true);
      scrollTo(0, scrollPosition);
    };
  }, [isLarge]);
}
