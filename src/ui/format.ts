/** Converts numbers and times to text and back. */

import { signal } from '@preact/signals';
import type { OpenRide } from '../engine/engine';
import { readSetting, writeSetting } from './settings';

const METRES_PER_MILE = 1609.344;
const METRES_PER_FOOT = 0.3048;
const DAY = 86400;

// --- distances and speeds ------------------------------------------------------------------------

export const miles = signal(readSetting('units') === 'mi');

export function setMiles(usesMiles: boolean) {
  miles.value = usesMiles;
  writeSetting('units', usesMiles ? 'mi' : 'km');
}

export const distanceUnit = () => (miles.value ? 'mi' : 'km');
export const speedUnit = () => (miles.value ? 'mph' : 'km/h');
export const climbUnit = () => (miles.value ? 'ft' : 'm');

/** Converts metres to kilometres or miles. */
export const inUnits = (metres: number) => metres / (miles.value ? METRES_PER_MILE : 1000);
/** The number of km/h or mph in one metre per second. */
export const speedScale = () => (miles.value ? 3600 / METRES_PER_MILE : 3.6);

export const distance = (metres: number, digits = 2) => decimal(inUnits(metres), digits);
export const speed = (metresPerSecond: number) => decimal(metresPerSecond * speedScale(), 1);
export const climb = (metres: number) => whole(miles.value ? metres / METRES_PER_FOOT : metres);
export const whole = (value: number) => decimal(value, 0);

/** A distance with its unit. Short ones are in metres: 850 m, 12.34 km, 123.4 km. */
export function reach(metres: number): string {
  const usesMetres = !miles.value && Math.abs(metres) < 995;
  if (usesMetres) return `${whole(metres)}\u00a0m`;
  const digits = Math.abs(inUnits(metres)) >= 100 ? 1 : 2;
  return `${distance(metres, digits)}\u00a0${distanceUnit()}`;
}

const decimalFormats = [0, 1, 2].map(
  digits =>
    new Intl.NumberFormat('en-GB', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }),
);

function decimal(value: number, digits: number): string {
  const roundsToZero = Math.abs(value) < 0.5 / 10 ** digits;
  const text = decimalFormats[digits].format(roundsToZero ? 0 : value);
  return text.replace('-', '\u2212');
}

// --- durations -----------------------------------------------------------------------------------

const twoDigits = (value: number) => String(value).padStart(2, '0');

function splitDuration(duration: number) {
  const total = Math.abs(Math.round(duration));
  return {
    hours: Math.floor(total / 3600),
    minutes: Math.floor(total / 60) % 60,
    seconds: total % 60,
  };
}

/** 1:02:11 */
export function hms(duration: number): string {
  const { hours, minutes, seconds } = splitDuration(duration);
  return `${hours}:${twoDigits(minutes)}:${twoDigits(seconds)}`;
}

/** 5:46 or 1:02:11 */
export function short(duration: number): string {
  const { hours, minutes, seconds } = splitDuration(duration);
  return hours ? hms(duration) : `${minutes}:${twoDigits(seconds)}`;
}

/** 5 min 36 s */
export function words(duration: number): string {
  const { hours, minutes, seconds } = splitDuration(duration);
  const parts: string[] = [];
  if (hours) parts.push(`${hours}\u00a0h`);
  if (minutes) parts.push(`${minutes}\u00a0min`);
  if (!hours && (seconds || !minutes)) parts.push(`${seconds}\u00a0s`);
  return parts.join(' ');
}

// --- times of day --------------------------------------------------------------------------------

/** Converts FIT seconds to local time, in seconds since 1970. */
const toLocal = ({ localStart, t0 }: OpenRide, time: number) => localStart + time - t0;
const secondOfDay = (localTime: number) => ((localTime % DAY) + DAY) % DAY;

/** 08:25:10 or 08:25 */
export function clock(openRide: OpenRide, time: number, withSeconds = true): string {
  const localTime = openRide.localStart + Math.round(time - openRide.t0);
  const { hours, minutes, seconds } = splitDuration(secondOfDay(localTime));
  const text = `${twoDigits(hours)}:${twoDigits(minutes)}`;
  return withSeconds ? `${text}:${twoDigits(seconds)}` : text;
}

/** The time of day, with the weekday if the ride goes on over midnight. */
export function when(openRide: OpenRide, time: number, withSeconds = true): string {
  const text = clock(openRide, time, withSeconds);
  if (!takesSeveralDays(openRide)) return text;
  return `${weekday.format(toLocal(openRide, time) * 1000)} ${text}`;
}

/** Sun 14 */
export function dayMark(openRide: OpenRide, time: number): string {
  return weekdayAndDay.format(toLocal(openRide, time) * 1000);
}

/** Sunday 14 June 2026, or 14–19 June 2026 */
export function day(openRide: OpenRide): string {
  const { localStart, length } = openRide;
  if (!takesSeveralDays(openRide)) return longDate.format(localStart * 1000);
  return dateWithoutWeekday.formatRange(localStart * 1000, (localStart + length - 1) * 1000);
}

function takesSeveralDays({ localStart, length }: OpenRide): boolean {
  return Math.floor(localStart / DAY) !== Math.floor((localStart + length - 1) / DAY);
}

// Local times are formatted as if they were UTC, so that the time zone of the browser does not
// matter.
const dateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
const weekday = dateFormat({ weekday: 'short' });
const weekdayAndDay = dateFormat({ weekday: 'short', day: 'numeric' });
const dateWithoutWeekday = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
const longDate = dateFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Reads a time of day that the rider has typed, for example 8:25:10, 8.25 or 082510.
 * Returns FIT seconds. On rides over several days, it is the day that is closest to `near`.
 */
export function parseClock(openRide: OpenRide, text: string, near: number): number | null {
  const parts = splitClock(text);
  if (!parts) return null;
  const [hours, minutes, seconds = 0] = parts.map(Number);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;

  const typed = hours * 3600 + minutes * 60 + seconds;
  let difference = typed - secondOfDay(toLocal(openRide, near));
  if (difference > DAY / 2) difference -= DAY;
  else if (difference < -DAY / 2) difference += DAY;
  return near + difference;
}

/** Splits a time into hours, minutes and perhaps seconds. */
function splitClock(text: string): string[] | null {
  const numbers = text.match(/\d+/g) ?? [];
  if (numbers.length === 2 || numbers.length === 3) return numbers;
  const isWithoutSeparators = numbers.length === 1 && /^\d{3,6}$/.test(numbers[0]);
  if (!isWithoutSeparators) return null;
  const hasSeconds = numbers[0].length > 4;
  return numbers[0].padStart(hasSeconds ? 6 : 4, '0').match(/\d\d/g);
}
