/**
 * The street map under the route: vector tiles from OpenFreeMap, drawn by MapLibre.
 *
 * It has no controls of its own. The route's camera moves it, and both are drawn in the same frame, so they never drift apart.
 */

import { Map as StreetMap, setWorkerUrl } from 'maplibre-gl';
import workerSource from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';

export interface Backdrop {
  move(lon: number, lat: number, zoom: number): void;
  resize(): void;
  destroy(): void;
}

/** One style for both themes: in the dark, the style sheet inverts it. */
const STYLE = 'https://tiles.openfreemap.org/styles/bright';

let prepared = false;
/** Browsers refuse a module worker on a page opened from disk. As a plain script it starts everywhere; the ending tells MapLibre that it is one. */
function prepare() {
  if (prepared) return;
  const plain = workerSource.replace(/;?export\s*\{[^{}]*\};?\s*(\/\/#[^\n]*)?\s*$/, ';');
  setWorkerUrl(URL.createObjectURL(new Blob([plain], { type: 'text/javascript' })) + '#worker.cjs');
  prepared = true;
}

/** Calls `onState` once the map shows, or when it cannot load. Throws where the browser cannot draw it at all. */
export function streetMap(
  host: HTMLElement,
  onState: (state: 'shown' | 'failed') => void,
): Backdrop {
  prepare();
  const box = document.createElement('div');
  box.className = 'street';
  host.prepend(box);
  let map: StreetMap,
    last = '';
  try {
    map = new StreetMap({
      container: box,
      style: STYLE,
      interactive: false,
      attributionControl: false,
      trackResize: false,
      fadeDuration: 120,
      maxZoom: 20,
      center: [0, 0],
      zoom: 1,
    });
  } catch (e) {
    box.remove();
    throw e;
  }
  map.once('idle', () => onState('shown'));
  map.on('error', () => {
    if (!map.isStyleLoaded()) onState('failed');
  });
  return {
    move(lon, lat, zoom) {
      const to = `${lon} ${lat} ${zoom}`;
      if (to === last) return;
      last = to;
      map.jumpTo({ center: [lon, lat], zoom });
      map.redraw();
    },
    resize() {
      last = '';
      map.resize();
    },
    destroy() {
      map.remove();
      box.remove();
    },
  };
}
