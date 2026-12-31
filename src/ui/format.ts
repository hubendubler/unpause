/** Numbers and times as the rider reads them. */

import { signal } from '@preact/signals';
import type { OpenRide } from '../engine/engine';

const remembered = () => {
  try {
    return localStorage.getItem('unpause.units');
  } catch {
    return null;
  }
};
/** Metric, unless the rider once chose miles. */
export const miles = signal(remembered() === 'mi');
export function setMiles(on: boolean) {
  miles.value = on;
  try {
    localStorage.setItem('unpause.units', on ? 'mi' : 'km');
  } catch {
    /* not remembered then */
  }
}

const two = (n: number) => String(n).padStart(2, '0');
const fixed = [0, 1, 2].map(
  d => new Intl.NumberFormat('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }),
);
const num = (x: number, digits: number) =>
  fixed[digits].format(Math.abs(x) < 0.5 / 10 ** digits ? 0 : x).replace('-', '\u2212');

const MILE = 1609.344,
  FOOT = 0.3048;
export const inUnits = (metres: number) => metres / (miles.value ? MILE : 1000);
export const unit = () => (miles.value ? 'mi' : 'km');
export const speedUnit = () => (miles.value ? 'mph' : 'km/h');
/** m/s to the rider's unit. */
export const speedScale = () => (miles.value ? 3600 / MILE : 3.6);
export const climbUnit = () => (miles.value ? 'ft' : 'm');

export const km = (metres: number, digits = 2) => num(inUnits(metres), digits);
export const kmLong = (metres: number) =>
  `${km(metres, Math.abs(inUnits(metres)) >= 100 ? 1 : 2)}\u00a0${unit()}`;
/** Short distances in metres, longer ones in km. */
export const reach = (metres: number) =>
  !miles.value && Math.abs(metres) < 995 ? `${num(metres, 0)}\u00a0m` : kmLong(metres);
export const speed = (mps: number) => num(mps * speedScale(), 1);
export const climb = (m: number) => num(miles.value ? m / FOOT : m, 0);
export const whole = (x: number) => num(x, 0);

/** 1:02:11 */
export function hms(seconds: number): string {
  const s = Math.abs(Math.round(seconds)),
    h = Math.floor(s / 3600);
  return `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
/** 5:46 or 1:02:11 */
export function short(seconds: number): string {
  const s = Math.abs(Math.round(seconds));
  return s >= 3600 ? hms(s) : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
/** 5 min 36 s */
export function words(seconds: number): string {
  const s = Math.abs(Math.round(seconds)),
    h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60;
  if (h) return m ? `${h}\u00a0h ${m}\u00a0min` : `${h}\u00a0h`;
  if (m) return s % 60 ? `${m}\u00a0min ${s % 60}\u00a0s` : `${m}\u00a0min`;
  return `${s}\u00a0s`;
}

/** Wall-clock time of a FIT second. */
export function clock(r: OpenRide, fit: number, seconds = true): string {
  const s = (((r.clock0 + Math.round(fit - r.t0)) % 86400) + 86400) % 86400;
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}${seconds ? ':' + two(s % 60) : ''}`;
}

const localDay = (r: OpenRide, fit: number) => Math.floor((r.clock0 + fit - r.t0) / 86400);
export const severalDays = (r: OpenRide) => localDay(r, r.t0) !== localDay(r, r.t0 + r.length - 1);
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const weekdayAndDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
/** The time, with the weekday if the ride runs over midnight. */
export const when = (r: OpenRide, fit: number, seconds = true) =>
  (severalDays(r) ? weekday.format((r.clock0 + fit - r.t0) * 1000) + ' ' : '') +
  clock(r, fit, seconds);
export const dayMark = (r: OpenRide, fit: number) =>
  weekdayAndDay.format((r.clock0 + fit - r.t0) * 1000);

/** Reads what the rider typed: 8:25:10, 8.25, 082510. Takes the moment closest to `near`. */
export function parseClock(r: OpenRide, text: string, near: number): number | null {
  const parts = text
    .trim()
    .split(/[^0-9]+/)
    .filter(Boolean);
  let h: number, m: number, s: number;
  if (parts.length === 1 && /^\d{3,6}$/.test(parts[0])) {
    const d = parts[0].length <= 4 ? parts[0].padStart(4, '0') + '00' : parts[0].padStart(6, '0');
    [h, m, s] = [+d.slice(0, 2), +d.slice(2, 4), +d.slice(4)];
  } else if (parts.length === 2 || parts.length === 3)
    [h, m, s] = [+parts[0], +parts[1], +(parts[2] ?? 0)];
  else return null;
  if (h > 23 || m > 59 || s > 59) return null;
  const now = (((r.clock0 + near - r.t0) % 86400) + 86400) % 86400;
  let by = h * 3600 + m * 60 + s - now;
  if (by > 43200) by -= 86400;
  else if (by < -43200) by += 86400;
  return near + by;
}

const oneDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fewDays = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
export const day = (r: OpenRide) =>
  severalDays(r)
    ? fewDays.formatRange(r.clock0 * 1000, (r.clock0 + r.length - 1) * 1000)
    : oneDay.format(r.clock0 * 1000);
