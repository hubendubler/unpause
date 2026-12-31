/**
 * Updates the summaries in a file: every lap and the whole session have a message with totals,
 * averages and maxima.
 *
 * The device measures more often than once per second, so its values cannot be calculated from the
 * samples exactly. Instead, they are calculated from the samples twice, with the old and with the
 * new pauses, and only the difference is applied to the stored values.
 */

import { type RecalculatedCounter, roundHalfToEven } from './counters';
import { type FitFile, type Message, MessageType, TIMESTAMP } from './fit-file';
import { MISSING, sampleIndexAt, type Samples } from './samples';

/** Fields that have the same number in lap and session messages. */
export const SummaryField = {
  startTime: 2,
  elapsed: 7,
  timer: 8,
  distance: 9,
  calories: 11,
} as const;

const MEASUREMENTS = [
  'speed',
  'heartRate',
  'cadence',
  'power',
  'altitude',
  'grade',
  'temperature',
] as const;
type Measurement = (typeof MEASUREMENTS)[number];
type FieldPerMeasurement = Partial<Record<Measurement, number>>;

/** Fields that have different numbers in lap and session messages. */
interface FieldNumbers {
  averageSpeed: number;
  enhancedAverageSpeed: number;
  enhancedMaximumSpeed: number;
  averagePower: number;
  normalizedPower: number;
  work: number;
  ascent: number;
  descent: number;
  heartRateZones: number;
  powerZones: number;
  trainingStress?: number;
  intensity?: number;
  averages: FieldPerMeasurement;
  maxima: FieldPerMeasurement;
  minima: FieldPerMeasurement;
}

const LAP_FIELDS: FieldNumbers = {
  averageSpeed: 13,
  enhancedAverageSpeed: 110,
  enhancedMaximumSpeed: 111,
  averagePower: 19,
  normalizedPower: 33,
  work: 41,
  ascent: 21,
  descent: 22,
  heartRateZones: 57,
  powerZones: 60,
  averages: { heartRate: 15, cadence: 17, altitude: 42, grade: 45, temperature: 50 },
  maxima: { speed: 14, heartRate: 16, cadence: 18, power: 20, altitude: 43, temperature: 51 },
  minima: { heartRate: 63, altitude: 62 },
};

const SESSION_FIELDS: FieldNumbers = {
  averageSpeed: 14,
  enhancedAverageSpeed: 124,
  enhancedMaximumSpeed: 125,
  averagePower: 20,
  normalizedPower: 34,
  work: 48,
  ascent: 22,
  descent: 23,
  heartRateZones: 65,
  powerZones: 68,
  trainingStress: 35,
  intensity: 36,
  averages: { heartRate: 16, cadence: 18, altitude: 49, grade: 52, temperature: 57 },
  maxima: { speed: 15, heartRate: 17, cadence: 19, power: 21, altitude: 50, temperature: 58 },
  minima: { heartRate: 64, altitude: 71 },
};

export interface Counters {
  distance: RecalculatedCounter;
  calories: RecalculatedCounter;
  ascent: RecalculatedCounter;
  descent: RecalculatedCounter;
}

/** Updates all laps and sessions in which a pause has changed and adds them to `replaced`. */
export function updateSummaries(
  file: FitFile,
  samples: Samples,
  active: Uint8Array,
  counters: Counters,
  replaced: Map<number, Message>,
) {
  const upperLimits = (type: number) =>
    file.find(type).map(i => file.message(i).get(1) ?? Infinity);
  const heartRateLimits = upperLimits(MessageType.heartRateZone);
  const powerLimits = upperLimits(MessageType.powerZone);

  for (const i of file.find(MessageType.lap, MessageType.session)) {
    const message = replaced.get(i) ?? file.message(i);
    const from = sampleIndexAt(samples.time, message.get(SummaryField.startTime) ?? 0);
    // If the end of the ride has moved, samples up to the later of both ends matter.
    const end = Math.max(message.get(TIMESTAMP) ?? 0, file.message(i).get(TIMESTAMP) ?? 0);
    const to = sampleIndexAt(samples.time, end);
    if (!hasChanged(samples.active, active, from, to)) continue;

    const statistics = (activeSamples: Uint8Array) =>
      calculateStatistics(samples, activeSamples, from, to, heartRateLimits, powerLimits);
    const fields =
      message.definition.messageType === MessageType.session ? SESSION_FIELDS : LAP_FIELDS;
    updateCounters(message, fields, counters, from, to);
    updateStatistics(message, fields, statistics(samples.active), statistics(active));
    replaced.set(i, message);
  }
}

function hasChanged(before: Uint8Array, after: Uint8Array, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    if (before[i] !== after[i]) return true;
  }
  return false;
}

/** Changes a field if the message has it and it contains a value. */
function update(message: Message, field: number | undefined, change: (stored: number) => number) {
  const stored = field === undefined ? null : message.get(field);
  if (stored !== null) message.set(field!, roundHalfToEven(change(stored)));
}

function updateCounters(
  message: Message,
  fields: FieldNumbers,
  counters: Counters,
  from: number,
  to: number,
) {
  const add = (field: number, { changes }: RecalculatedCounter) => {
    let change = 0;
    for (let i = from; i < to; i++) change += changes[i];
    update(message, field, stored => stored + change);
  };
  add(SummaryField.distance, counters.distance);
  add(SummaryField.calories, counters.calories);
  add(fields.ascent, counters.ascent);
  add(fields.descent, counters.descent);
}

function updateStatistics(
  message: Message,
  fields: FieldNumbers,
  before: Statistics,
  after: Statistics,
) {
  update(message, SummaryField.timer, stored => stored + 1000 * (after.seconds - before.seconds));
  const seconds = message.get(SummaryField.timer)! / 1000;
  const distance = message.get(SummaryField.distance);
  if (distance !== null && seconds > 0) {
    const averageSpeed = (distance * 10) / seconds;
    update(message, fields.averageSpeed, () => averageSpeed);
    update(message, fields.enhancedAverageSpeed, () => averageSpeed);
  }

  updatePower(message, fields, before, after, seconds);
  updateZones(message, fields.heartRateZones, before.heartRateZones, after.heartRateZones);
  updateZones(message, fields.powerZones, before.powerZones, after.powerZones);

  for (const measurement of MEASUREMENTS) {
    const rangeBefore = before.ranges[measurement];
    const rangeAfter = after.ranges[measurement];
    if (!rangeBefore || !rangeAfter) continue;
    const maximum = (stored: number) =>
      newExtreme(Math.max, stored, rangeBefore.maximum, rangeAfter.maximum);
    const minimum = (stored: number) =>
      newExtreme(Math.min, stored, rangeBefore.minimum, rangeAfter.minimum);
    update(
      message,
      fields.averages[measurement],
      stored => stored + rangeAfter.average - rangeBefore.average,
    );
    update(message, fields.maxima[measurement], maximum);
    update(message, fields.minima[measurement], minimum);
    if (measurement === 'speed') update(message, fields.enhancedMaximumSpeed, maximum);
  }
}

/**
 * The stored extreme can lie beyond all samples. It stays valid unless the most extreme sample is
 * paused now.
 */
function newExtreme(
  extreme: (a: number, b: number) => number,
  stored: number,
  before: number,
  after: number,
): number {
  const isStillIncluded = extreme(before, after) === after;
  return isStillIncluded ? extreme(stored, after) : after;
}

function updatePower(
  message: Message,
  fields: FieldNumbers,
  before: Statistics,
  after: Statistics,
  seconds: number,
) {
  if (message.get(fields.work) && before.work) {
    update(message, fields.work, stored => (stored * after.work) / before.work);
    const work = message.get(fields.work)!;
    if (seconds > 0) update(message, fields.averagePower, () => work / seconds);
  }

  const stored = message.get(fields.normalizedPower);
  if (!stored || !before.normalizedPower) return;
  const normalizedPower = stored + after.normalizedPower - before.normalizedPower;
  const ratio = normalizedPower / stored;
  update(message, fields.normalizedPower, () => normalizedPower);
  update(message, fields.intensity, intensity => (intensity * normalizedPower) / stored);
  update(
    message,
    fields.trainingStress,
    stress => (stress * ratio ** 2 * after.seconds) / before.seconds,
  );
}

function updateZones(message: Message, field: number, before: number[], after: number[]) {
  const stored = message.getList(field);
  const hasValues = stored && stored.length === after.length && stored.every(time => time !== null);
  const isChanged = after.some((time, zone) => time !== before[zone]);
  if (!hasValues || !isChanged) return;
  message.setList(
    field,
    stored.map((time, zone) => roundHalfToEven(Math.max(0, time + after[zone] - before[zone]))),
  );
}

interface ValueRange {
  average: number;
  maximum: number;
  minimum: number;
}

/** Statistics over the active samples of a lap or session. */
interface Statistics {
  seconds: number;
  /** In joules. */
  work: number;
  normalizedPower: number;
  /** Null for a measurement without values. */
  ranges: Record<Measurement, ValueRange | null>;
  /** Milliseconds per zone. */
  heartRateZones: number[];
  powerZones: number[];
}

function calculateStatistics(
  samples: Samples,
  active: Uint8Array,
  from: number,
  to: number,
  heartRateLimits: number[],
  powerLimits: number[],
): Statistics {
  const power: number[] = [];
  for (let i = from; i < to; i++) {
    if (active[i]) power.push(samples.power[i] === MISSING ? 0 : samples.power[i]);
  }
  // The average cadence only covers the time spent pedalling.
  const ranges = MEASUREMENTS.map(measurement => [
    measurement,
    calculateRange(samples[measurement], active, from, to, measurement === 'cadence'),
  ]);
  return {
    seconds: power.length,
    work: power.reduce((sum, watts) => sum + watts, 0),
    normalizedPower: calculateNormalizedPower(power),
    ranges: Object.fromEntries(ranges),
    heartRateZones: calculateZones(samples.heartRate, active, from, to, heartRateLimits),
    powerZones: calculateZones(samples.power, active, from, to, powerLimits),
  };
}

function calculateRange(
  values: Int32Array,
  active: Uint8Array,
  from: number,
  to: number,
  ignoreZeros: boolean,
): ValueRange | null {
  let count = 0;
  let sum = 0;
  let maximum = -Infinity;
  let minimum = Infinity;
  for (let i = from; i < to; i++) {
    const value = values[i];
    if (!active[i] || value === MISSING || (ignoreZeros && value === 0)) continue;
    count++;
    sum += value;
    if (value > maximum) maximum = value;
    if (value < minimum) minimum = value;
  }
  return count ? { average: sum / count, maximum, minimum } : null;
}

/** The fourth root of the average fourth power of a 30-second moving average. */
function calculateNormalizedPower(power: number[]): number {
  const WINDOW = 30;
  const windows = power.length - WINDOW + 1;
  if (windows < 1) return 0;

  let windowSum = 0;
  let sumOfFourthPowers = 0;
  for (let i = 0; i < power.length; i++) {
    windowSum += power[i];
    if (i >= WINDOW) windowSum -= power[i - WINDOW];
    if (i >= WINDOW - 1) sumOfFourthPowers += (windowSum / WINDOW) ** 4;
  }
  return (sumOfFourthPowers / windows) ** 0.25;
}

/**
 * Adds up the time in each zone. A zone is given by its upper limit, and the last one also contains
 * everything above it.
 */
function calculateZones(
  values: Int32Array,
  active: Uint8Array,
  from: number,
  to: number,
  upperLimits: number[],
): number[] {
  const milliseconds = upperLimits.map(() => 0);
  const lastZone = upperLimits.length - 1;
  if (lastZone < 0) return milliseconds;
  for (let i = from; i < to; i++) {
    if (!active[i] || values[i] === MISSING) continue;
    let zone = 0;
    while (zone < lastZone && values[i] > upperLimits[zone]) zone++;
    milliseconds[zone] += 1000;
  }
  return milliseconds;
}
