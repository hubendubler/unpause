/** The once-per-second samples of a ride as plain number columns. */

import { type Definition, type Field, type FitFile, FitError, PAUSED_RECORD, RECORD, TIMESTAMP } from './codec';

/** Marks a missing value in the integer columns. */
export const NONE = -0x80000000;

export interface Samples {
  n: number;
  /** Message index in the file. */
  msg: Uint32Array;
  /** FIT seconds. */
  time: Float64Array;
  /** 1 = the device counted this second, 0 = it was paused. */
  active: Uint8Array;
  /** cm */
  dist: Float64Array;
  /** mm/s */
  speed: Int32Array;
  power: Int32Array;
  heart: Int32Array;
  cadence: Int32Array;
  /** 0.2 m steps from -500 m, as stored */
  alt: Int32Array;
  grade: Int32Array;
  temp: Int32Array;
  kcal: Int32Array;
  /** semicircles */
  lat: Int32Array;
  lon: Int32Array;
  /** Wahoo's running climb totals, m */
  ascent: Int32Array;
  descent: Int32Array;
}

/** Record fields that count up during the ride and stand still during a pause. */
export interface CounterFields {
  ascent: [dev: number, num: number] | null;
  descent: [dev: number, num: number] | null;
}

export const DIST = 5, KCAL = 33;

type Reader = (view: DataView, at: number) => number;

function reader(d: Definition, num: number, dev = -1): Reader | null {
  const f: Field | undefined = d.field(num, dev);
  if (!f) return null;
  const { at, base } = f, le = d.little;
  switch (base) {
    case 0x00: case 0x02: return (v, p) => { const x = v.getUint8(p + at); return x === 0xff ? NONE : x; };
    case 0x01: return (v, p) => { const x = v.getInt8(p + at); return x === 0x7f ? NONE : x; };
    case 0x83: return (v, p) => { const x = v.getInt16(p + at, le); return x === 0x7fff ? NONE : x; };
    case 0x84: return (v, p) => { const x = v.getUint16(p + at, le); return x === 0xffff ? NONE : x; };
    case 0x85: return (v, p) => { const x = v.getInt32(p + at, le); return x === 0x7fffffff ? NONE : x; };
    case 0x86: return (v, p) => { const x = v.getUint32(p + at, le); return x === 0xffffffff ? NONE : x; };
    default: return null;
  }
}

/** The first of several fields a layout offers (newer files use the "enhanced" speed and altitude fields). */
const either = (d: Definition, ...nums: number[]) => {
  for (const n of nums) { const r = reader(d, n); if (r) return r; }
  return null;
};

/** `paused` says whether message 65280 holds paused seconds. Other makers may use that number for anything. */
export function readSamples(file: FitFile, counters: CounterFields, paused: boolean): Samples {
  const { count, def, isDef, defs, at, view } = file;
  const wanted = defs.map(d => d.number === RECORD || (paused && d.number === PAUSED_RECORD));
  // Wahoo does not document its paused samples. They are only trusted while they look like normal ones.
  const normal = defs.filter(d => d.number === RECORD);
  if (paused && defs.some(d => d.number === PAUSED_RECORD && !(d.field(TIMESTAMP)?.size === 4 && normal.every(r => d.agrees(r))))) throw new FitError('unsupported', 'unknown layout of paused samples');
  let n = 0;
  for (let i = 0; i < count; i++) if (!isDef[i] && wanted[def[i]]) n++;
  if (!n) throw new FitError('no-ride');

  const ints = () => new Int32Array(n).fill(NONE);
  const s: Samples = {
    n, msg: new Uint32Array(n), time: new Float64Array(n), active: new Uint8Array(n), dist: new Float64Array(n).fill(NONE),
    speed: ints(), power: ints(), heart: ints(), cadence: ints(), alt: ints(), grade: ints(), temp: ints(), kcal: ints(),
    lat: ints(), lon: ints(), ascent: ints(), descent: ints(),
  };
  type Column = [Float64Array | Int32Array, Reader];
  const columnsOf = defs.map((d, id): Column[] => {
    if (!wanted[id]) return [];
    const list: [Float64Array | Int32Array, Reader | null][] = [
      [s.time, reader(d, TIMESTAMP)], [s.dist, reader(d, DIST)], [s.speed, either(d, 6, 73)], [s.power, reader(d, 7)],
      [s.heart, reader(d, 3)], [s.cadence, reader(d, 4)], [s.alt, either(d, 2, 78)], [s.grade, reader(d, 9)],
      [s.temp, reader(d, 13)], [s.kcal, reader(d, KCAL)], [s.lat, reader(d, 0)], [s.lon, reader(d, 1)],
      [s.ascent, counters.ascent && reader(d, counters.ascent[1], counters.ascent[0])],
      [s.descent, counters.descent && reader(d, counters.descent[1], counters.descent[0])],
    ];
    return list.filter((c): c is Column => c[1] !== null);
  });

  for (let i = 0, k = 0; i < count; i++) {
    const id = def[i];
    if (isDef[i] || !wanted[id]) continue;
    const p = at[i], columns = columnsOf[id];
    for (let c = 0; c < columns.length; c++) columns[c][0][k] = columns[c][1](view, p);
    s.msg[k] = i;
    s.active[k] = defs[id].number === RECORD ? 1 : 0;
    k++;
  }
  // A clock correction can set the time back for a moment. Searching by time needs it to never fall.
  for (let k = 1; k < n; k++) if (!(s.time[k] >= s.time[k - 1])) s.time[k] = s.time[k - 1];
  return s;
}

/** First sample at or after a time. */
export function indexAt(time: Float64Array, t: number): number {
  let lo = 0, hi = time.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (time[mid] < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}
