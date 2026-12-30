/** Opens and repairs rides. Runs in a worker, or on the page itself where workers are not allowed. */

import { FitFile, LAP } from '../core/codec';
import type { Pause } from '../core/pauses';
import { repair, type Repaired } from '../core/repair';
import { readRide, type Ride, storedTotals, toUnix, type Totals } from '../core/ride';
import { NONE, type Samples } from '../core/samples';
import { verify } from '../core/verify';
import { synthRide } from '../demo/synth';
import { type LiveData, liveData } from './live';

/** The columns the page needs to keep its totals up to date. */
export type SlimSamples = Pick<Samples, 'n' | 'time' | 'active' | 'alt' | 'ascent'>;
export type SlimRide = Omit<Ride, 'samples'> & { samples: SlimSamples };

export interface OpenRide {
  name: string;
  ride: SlimRide;
  live: LiveData;
  stored: Totals;
  chart: ChartData;
  route: RouteData;
  /** Local wall-clock time of second 0, as unix seconds. */
  clock0: number;
  /** FIT seconds of second 0. */
  t0: number;
  /** Length in seconds, pauses included. */
  length: number;
  /** The ride cannot end before this second: its last lap starts here. */
  minEnd: number;
  madeUp: boolean;
}

/** Speed on a one-second grid, plus coarser versions that each halve the resolution. */
export interface ChartData {
  levels: Float32Array[];
  /** m/s, high enough for all but stray peaks. */
  top: number;
}

/** The track on the flat plane that web maps use, in metres from its centre: x to the east, y to the south. */
export interface RouteData {
  /** Position for every second of the ride. NaN without a fix. */
  x: Float32Array;
  y: Float32Array;
  /** Half the width and height. */
  w: number;
  h: number;
  /** The centre in degrees. */
  lat: number;
  lon: number;
  points: number;
  /** The seconds worth drawing, for ever coarser scales. */
  levels: RouteLevel[];
}

export interface RouteLevel {
  /** Metres between neighbouring points, at least. */
  gap: number;
  /** Seconds since the start, in order. */
  at: Uint32Array;
  /** West, north, east, south of every `BOX` points, to skip what is out of sight. */
  box: Float32Array;
}
export const BOX = 128;

function chartData(ride: Ride, length: number): ChartData {
  const s = ride.samples, base = new Float32Array(length), t0 = s.time[0];
  for (let i = 0; i < s.n; i++) base[s.time[i] - t0] = s.speed[i] === NONE ? 0 : s.speed[i] / 1000;
  const levels = [base];
  while (levels[levels.length - 1].length > 256) {
    const a = levels[levels.length - 1], b = new Float32Array(Math.ceil(a.length / 2));
    for (let i = 0; i < b.length; i++) b[i] = 2 * i + 1 < a.length ? (a[2 * i] + a[2 * i + 1]) / 2 : a[2 * i];
    levels.push(b);
  }
  const counts = new Uint32Array(400);
  let moving = 0;
  for (const v of base) if (v > 0.5) { moving++; counts[Math.min(399, (v * 10) | 0)]++; }
  let top = 0;
  for (let k = 399, above = 0; k >= 0; k--) { above += counts[k]; if (above > moving * 0.002) { top = (k + 1) / 10; break; } }
  return { levels, top: Math.max(top, 7) };
}

function routeData(ride: Ride, length: number): RouteData {
  const s = ride.samples, x = new Float32Array(length).fill(NaN), y = new Float32Array(length).fill(NaN), t0 = s.time[0];
  const unit = Math.PI / 2 ** 31, north = (semi: number) => Math.asinh(Math.tan(semi * unit));
  let west = Infinity, east = -Infinity, low = Infinity, high = -Infinity, points = 0;
  for (let i = 0; i < s.n; i++) {
    if (s.lat[i] === NONE || s.lon[i] === NONE) continue;
    points++;
    const lo = s.lon[i] * unit, la = north(s.lat[i]);
    if (lo < west) west = lo;
    if (lo > east) east = lo;
    if (la < low) low = la;
    if (la > high) high = la;
  }
  if (!points) return { x, y, w: 1, h: 1, lat: 0, lon: 0, points, levels: [] };
  const lon = (west + east) / 2, mid = (low + high) / 2, lat = Math.atan(Math.sinh(mid)), metres = 6371008.8 * Math.cos(lat);
  for (let i = 0; i < s.n; i++) {
    if (s.lat[i] === NONE || s.lon[i] === NONE) continue;
    x[s.time[i] - t0] = (s.lon[i] * unit - lon) * metres;
    y[s.time[i] - t0] = (mid - north(s.lat[i])) * metres;
  }
  return {
    x, y, points, w: Math.max(1, ((east - west) / 2) * metres), h: Math.max(1, ((high - low) / 2) * metres),
    lat: (lat * 180) / Math.PI, lon: (lon * 180) / Math.PI, levels: routeLevels(x, y),
  };
}

function routeLevels(x: Float32Array, y: Float32Array): RouteLevel[] {
  const levels: RouteLevel[] = [];
  let from = Uint32Array.from({ length: x.length }, (_, i) => i).filter(i => x[i] === x[i]);
  for (let gap = 0; ; gap = gap ? gap * 3 : 3) {
    if (gap) {
      let last = -1;
      from = from.filter(i => {
        if (last >= 0 && Math.hypot(x[i] - x[last], y[i] - y[last]) < gap) return false;
        last = i;
        return true;
      });
    }
    const box = new Float32Array(Math.ceil(from.length / BOX) * 4);
    for (let c = 0; c * 4 < box.length; c++) {
      let w = Infinity, n = Infinity, e = -Infinity, s = -Infinity;
      for (let k = c * BOX; k <= Math.min((c + 1) * BOX, from.length - 1); k++) { // one more, for the line to the next box
        const px = x[from[k]], py = y[from[k]];
        w = Math.min(w, px); e = Math.max(e, px); n = Math.min(n, py); s = Math.max(s, py);
      }
      box.set([w, n, e, s], c * 4);
    }
    levels.push({ gap, at: from, box });
    if (from.length < 1500 || gap > 5000) return levels;
  }
}

export class Engine {
  private file: FitFile | null = null;
  private ride: Ride | null = null;

  open(name: string, bytes: Uint8Array, madeUp = false): OpenRide {
    const file = new FitFile(bytes), ride = readRide(file), s = ride.samples;
    this.file = file;
    this.ride = ride;
    const t0 = s.time[0], length = s.time[s.n - 1] - t0 + 1;
    const laps = file.find(LAP).map(i => file.message(i).get(2) ?? 0);
    // Copies, because the page takes these over while the engine goes on using its own.
    const samples: SlimSamples = { n: s.n, time: s.time.slice(), active: s.active.slice(), alt: s.alt.slice(), ascent: s.ascent.slice() };
    return {
      name, ride: { ...ride, samples }, live: liveData(ride), stored: storedTotals(file), chart: chartData(ride, length), route: routeData(ride, length),
      t0, length, clock0: toUnix(t0) + ride.utcOffset, minEnd: Math.max(t0, ...laps) + 1, madeUp,
    };
  }

  sample(): OpenRide {
    return this.open('made-up-ride.fit', synthRide({
      seconds: 6600, start: '2026-06-14T09:12:00', utcOffset: 7200, seed: 11,
      stops: [{ at: 610, rest: 31 }, { at: 1425, rest: 54 }, { at: 2710, rest: 520, forgot: 560 }, { at: 4980, rest: 24 }, { at: 5790, rest: 67 }],
    }), true);
  }

  save(pauses: Pause[]): Repaired {
    if (!this.file || !this.ride) throw new Error('no ride is open');
    const fixed = repair(this.file, this.ride, pauses);
    verify(this.file, pauses, fixed);
    return fixed;
  }
}
