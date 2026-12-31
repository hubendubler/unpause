/** The route of a ride on a map, at several levels of detail. */

import { MISSING, type Samples } from '../core/samples';

/**
 * The route in the projection that web maps use, in metres from its centre: x to the east, y to the
 * south.
 */
export interface RouteData {
  /** Position for every second of the ride. NaN where the file has none. */
  x: Float32Array;
  y: Float32Array;
  /** Half the size of the area that the route covers. */
  halfWidth: number;
  halfHeight: number;
  /** The centre in degrees. */
  lat: number;
  lon: number;
  /** Number of seconds with a position. */
  points: number;
  levels: RouteLevel[];
}

/** A selection of points that is detailed enough for a certain scale. */
export interface RouteLevel {
  /** The points are at least this many metres apart. */
  gap: number;
  /** The points, each as the second at which it was recorded. */
  seconds: Uint32Array;
  /**
   * The bounds of every group of `BOX_SIZE` points: west, north, east and south.
   * They make it possible to skip groups that are out of sight.
   */
  boxes: Float32Array;
}

export const BOX_SIZE = 128;

/** Returns the index of the first point at or after a second. */
export function indexOfSecond(seconds: Uint32Array, second: number): number {
  let low = 0;
  let high = seconds.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (seconds[middle] < second) low = middle + 1;
    else high = middle;
  }
  return low;
}

export const EARTH_RADIUS = 6371008.8;
const RADIANS_PER_SEMICIRCLE = Math.PI / 2 ** 31;
const degrees = (radians: number) => (radians * 180) / Math.PI;
/** Web Mercator stretches the latitude, more so towards the poles. */
const mercator = (semicircles: number) =>
  Math.asinh(Math.tan(semicircles * RADIANS_PER_SEMICIRCLE));

export function createRoute(samples: Samples, seconds: number): RouteData {
  const x = new Float32Array(seconds).fill(NaN);
  const y = new Float32Array(seconds).fill(NaN);
  const { count, latitude, longitude, time } = samples;
  const hasPosition = (i: number) => latitude[i] !== MISSING && longitude[i] !== MISSING;

  let points = 0;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (let i = 0; i < count; i++) {
    if (!hasPosition(i)) continue;
    points++;
    const eastward = longitude[i] * RADIANS_PER_SEMICIRCLE;
    const northward = mercator(latitude[i]);
    west = Math.min(west, eastward);
    east = Math.max(east, eastward);
    south = Math.min(south, northward);
    north = Math.max(north, northward);
  }
  if (!points) {
    return { x, y, halfWidth: 1, halfHeight: 1, lat: 0, lon: 0, points, levels: [] };
  }

  const centreX = (west + east) / 2;
  const centreY = (south + north) / 2;
  const centreLatitude = Math.atan(Math.sinh(centreY));
  const metres = EARTH_RADIUS * Math.cos(centreLatitude);
  for (let i = 0; i < count; i++) {
    if (!hasPosition(i)) continue;
    const second = time[i] - time[0];
    x[second] = (longitude[i] * RADIANS_PER_SEMICIRCLE - centreX) * metres;
    y[second] = (centreY - mercator(latitude[i])) * metres;
  }
  return {
    x,
    y,
    halfWidth: Math.max(1, ((east - west) / 2) * metres),
    halfHeight: Math.max(1, ((north - south) / 2) * metres),
    lat: degrees(centreLatitude),
    lon: degrees(centreX),
    points,
    levels: createLevels(x, y),
  };
}

/** The first level contains all points. The gaps of the others are 3 m, 9 m, 27 m and so on. */
function createLevels(x: Float32Array, y: Float32Array): RouteLevel[] {
  let seconds = secondsWithPosition(x);
  let gap = 0;
  const levels = [{ gap, seconds, boxes: createBoxes(seconds, x, y) }];
  while (seconds.length >= 1500 && gap <= 5000) {
    gap = gap ? gap * 3 : 3;
    seconds = thinOut(seconds, gap, x, y);
    levels.push({ gap, seconds, boxes: createBoxes(seconds, x, y) });
  }
  return levels;
}

function secondsWithPosition(x: Float32Array): Uint32Array {
  const seconds = new Uint32Array(x.length);
  let count = 0;
  for (let second = 0; second < x.length; second++) {
    if (!Number.isNaN(x[second])) seconds[count++] = second;
  }
  return seconds.slice(0, count);
}

/** Drops all points that are closer than `gap` to the last one that was kept. */
function thinOut(points: Uint32Array, gap: number, x: Float32Array, y: Float32Array): Uint32Array {
  let last = -1;
  return points.filter(point => {
    if (last >= 0 && Math.hypot(x[point] - x[last], y[point] - y[last]) < gap) return false;
    last = point;
    return true;
  });
}

function createBoxes(points: Uint32Array, x: Float32Array, y: Float32Array): Float32Array {
  const boxes = new Float32Array(Math.ceil(points.length / BOX_SIZE) * 4);
  for (let first = 0; first < points.length; first += BOX_SIZE) {
    // One more point, because the line continues to the next box.
    const group = points.subarray(first, first + BOX_SIZE + 1);
    let west = Infinity;
    let north = Infinity;
    let east = -Infinity;
    let south = -Infinity;
    for (const point of group) {
      west = Math.min(west, x[point]);
      north = Math.min(north, y[point]);
      east = Math.max(east, x[point]);
      south = Math.max(south, y[point]);
    }
    boxes.set([west, north, east, south], (first / BOX_SIZE) * 4);
  }
  return boxes;
}
