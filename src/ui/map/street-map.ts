/**
 * The street map below the route. MapLibre draws it with tiles from OpenFreeMap, and the camera of
 * the route moves it.
 */

import { Map as MapLibre, setWorkerUrl } from 'maplibre-gl';
import workerSource from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';

export interface StreetMap {
  move(lon: number, lat: number, zoom: number): void;
  resize(): void;
  destroy(): void;
}

/** The style sheet inverts this style for the dark theme. */
const STYLE = 'https://tiles.openfreemap.org/styles/bright';

let isWorkerPrepared = false;

/**
 * MapLibre's worker is a module, but browsers refuse those on a page that was opened from disk.
 * Without its exports, the same code also runs as a classic script. MapLibre recognises that by the
 * ending `.cjs`.
 */
function prepareWorker() {
  if (isWorkerPrepared) return;
  const exports = /;?export\s*\{[^{}]*\};?\s*(\/\/#[^\n]*)?\s*$/;
  const script = new Blob([workerSource.replace(exports, ';')], { type: 'text/javascript' });
  setWorkerUrl(`${URL.createObjectURL(script)}#worker.cjs`);
  isWorkerPrepared = true;
}

/**
 * Adds a street map to an element. `onState` is called when the map is visible or if it cannot be
 * loaded. Throws an error if the browser does not support WebGL.
 */
export function createStreetMap(
  host: HTMLElement,
  onState: (state: 'shown' | 'failed') => void,
): StreetMap {
  prepareWorker();
  const container = document.createElement('div');
  container.className = 'street';
  host.prepend(container);
  let map: MapLibre;
  try {
    map = new MapLibre({
      container,
      style: STYLE,
      center: [0, 0],
      zoom: 1,
      maxZoom: 20,
      interactive: false,
      attributionControl: false,
      trackResize: false,
      fadeDuration: 120,
    });
  } catch (error) {
    container.remove();
    throw error;
  }
  map.once('idle', () => onState('shown'));
  map.on('error', () => {
    if (!map.isStyleLoaded()) onState('failed');
  });

  let lastPosition = '';
  return {
    move(lon, lat, zoom) {
      const position = `${lon} ${lat} ${zoom}`;
      if (position === lastPosition) return;
      lastPosition = position;
      map.jumpTo({ center: [lon, lat], zoom });
      // Draws at once, so that the streets and the route move in the same frame.
      map.redraw();
    },
    resize() {
      lastPosition = '';
      map.resize();
    },
    destroy() {
      map.remove();
      container.remove();
    },
  };
}
