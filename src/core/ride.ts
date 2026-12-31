/** Everything this app needs to know about a recorded ride. */

import { recordedSteps } from './counters';
import { FIT_EPOCH, type FitFile, type Message, MessageType, TIMESTAMP } from './fit-file';
import {
  findMovement,
  findStops,
  hasPedalData,
  type Movement,
  type Pause,
  shortenPause,
  type Stop,
} from './pauses';
import { type ClimbingFields, MISSING, readSamples, sampleIndexAt, type Samples } from './samples';

const WAHOO_MANUFACTURER = 32;

// Field numbers in the messages that are read here.
const FileIdField = { manufacturer: 1 } as const;
const FieldDescriptionField = { developer: 0, fieldNumber: 1, name: 3 } as const;
const DeviceInfoField = { deviceIndex: 0, productName: 27 } as const;
const SessionField = { elapsed: 7, timer: 8, distance: 9, calories: 11, ascent: 22 } as const;
export const ActivityField = { timer: 0, localTime: 5 } as const;
export const EventField = { event: 0, type: 1, trigger: 3 } as const;

/** Values of the fields in event messages. */
export const TIMER_EVENT = 0;
export const TimerEventType = {
  start: 0,
  stop: 1,
  stopAll: 4,
  stopDisable: 8,
  stopDisableAll: 9,
} as const;
export const EventTrigger = { manual: 0, automatic: 1 } as const;

const STOP_TYPES: (number | null)[] = [
  TimerEventType.stop,
  TimerEventType.stopAll,
  TimerEventType.stopDisable,
  TimerEventType.stopDisableAll,
];

export interface MovementInPause {
  /** Index of the pause in `Ride.recorded`. */
  pause: number;
  movement: Movement;
}

export interface Ride {
  samples: Samples;
  climbingFields: ClimbingFields;
  /** The pauses in the file. */
  recorded: Pause[];
  /**
   * For every recorded pause, the pauses that should replace it. A pause without riding in it is
   * replaced by itself.
   */
  suggested: Pause[][];
  /** All movement during pauses, even if it is probably not riding. */
  found: MovementInPause[];
  /** Stops of five minutes or more, whether they were paused or not. */
  stops: Stop[];
  estimates: Estimates;
  /** Difference between local time and UTC in seconds. */
  utcOffset: number;
  device: string;
  isWahoo: boolean;
  /** Whether the file contains samples from pauses. */
  hasPausedSamples: boolean;
}

/** Averages from the parts of the ride that were counted, to estimate the parts that were not. */
export interface Estimates {
  /** Distance according to the device, divided by speed × time. */
  wheelFactor: number;
  /** Calories, work and time while the timer was running. */
  calories: number;
  joules: number;
  seconds: number;
}

export interface Totals {
  /** In metres. */
  distance: number;
  /** Moving time in seconds. */
  timer: number;
  /** Time from start to end in seconds. */
  elapsed: number;
  calories: number;
  /** In metres. */
  ascent: number;
}

export function readRide(file: FitFile): Ride {
  const manufacturer = file
    .find(MessageType.fileId)
    .map(i => file.message(i).get(FileIdField.manufacturer))[0];
  const isWahoo = manufacturer === WAHOO_MANUFACTURER;
  const climbingFields = readClimbingFields(file);
  const samples = readSamples(file, climbingFields, isWahoo);
  const recorded = readPauses(file, samples);
  const estimates = calculateEstimates(samples);

  const hasPedals = hasPedalData(samples);
  const movements = recorded.map(pause =>
    findMovement(samples, pause, estimates.wheelFactor, hasPedals),
  );
  return {
    samples,
    climbingFields,
    recorded,
    suggested: recorded.map((pause, i) =>
      shortenPause(
        pause,
        movements[i].filter(movement => !movement.doubt),
      ),
    ),
    found: movements.flatMap((list, pause) => list.map(movement => ({ pause, movement }))),
    stops: findStops(samples),
    estimates,
    utcOffset: readUtcOffset(file),
    device: readDeviceName(file) || (isWahoo ? 'Wahoo' : ''),
    isWahoo,
    hasPausedSamples: samples.active.includes(0),
  };
}

/**
 * Wahoo stores ascent and descent in developer fields, whose names and numbers are described in the
 * file.
 */
function readClimbingFields(file: FitFile): ClimbingFields {
  const descriptions = file.find(MessageType.fieldDescription).map(i => file.message(i));
  const fieldNamed = (name: string) => {
    const description = descriptions.find(
      message => message.getText(FieldDescriptionField.name) === name,
    );
    if (!description) return null;
    return {
      developer: description.get(FieldDescriptionField.developer)!,
      fieldNumber: description.get(FieldDescriptionField.fieldNumber)!,
    };
  };
  return { ascent: fieldNamed('ascent'), descent: fieldNamed('descent') };
}

/** The activity message contains the time of its end twice, in UTC and in local time. */
function readUtcOffset(file: FitFile): number {
  const activity = file.find(MessageType.activity).map(i => file.message(i))[0];
  const local = activity?.get(ActivityField.localTime);
  const utc = activity?.get(TIMESTAMP);
  return local && utc ? local - utc : 0;
}

function readDeviceName(file: FitFile): string {
  const isRecordingDevice = (message: Message) => message.get(DeviceInfoField.deviceIndex) === 0;
  const devices = file
    .find(MessageType.deviceInfo)
    .map(i => file.message(i))
    .filter(isRecordingDevice);
  const names = devices.map(message => message.getText(DeviceInfoField.productName));
  return names.find(name => name !== '') ?? '';
}

function readPauses(file: FitFile, samples: Samples): Pause[] {
  const pauses = pausesFromEvents(file, samples);
  const active = activeSamples(samples.time, pauses);
  const agrees = active.every((value, i) => value === samples.active[i]);
  if (agrees || !samples.active.includes(0)) return pauses;
  return pausesFromSamples(samples, pauses);
}

/**
 * Reads the pauses from the events that the device writes when the timer is stopped and started.
 */
function pausesFromEvents(file: FitFile, samples: Samples): Pause[] {
  const pauses: Pause[] = [];
  let stop: { time: number; manual: boolean } | null = null;

  for (const i of file.find(MessageType.event)) {
    const event = file.message(i);
    if (event.get(EventField.event) !== TIMER_EVENT) continue;

    const type = event.get(EventField.type);
    const time = event.get(TIMESTAMP)!;
    const manual = event.get(EventField.trigger) !== EventTrigger.automatic;
    if (type === TimerEventType.start) {
      if (stop) {
        pauses.push({
          start: stop.time,
          end: time,
          open: false,
          manual: stop.manual,
          endManual: manual,
        });
      }
      stop = null;
    } else if (!stop && STOP_TYPES.includes(type)) {
      stop = { time, manual };
    }
  }

  // The stop at the end of a ride comes after the last sample. If samples follow, the ride ended
  // while it was paused.
  const lastTime = samples.time[samples.count - 1];
  if (stop && stop.time <= lastTime) {
    pauses.push({
      start: stop.time,
      end: lastTime + 1,
      open: true,
      manual: stop.manual,
      endManual: false,
    });
  }
  return pauses;
}

/**
 * Reads the pauses from the samples, for files whose events do not match them. The events only say
 * who pressed the button.
 */
function pausesFromSamples({ count, time, active }: Samples, fromEvents: Pause[]): Pause[] {
  const pauses: Pause[] = [];
  let i = 0;
  while (i < count) {
    if (active[i]) {
      i++;
      continue;
    }
    const start = time[i];
    while (i < count && !active[i]) i++;
    const open = i === count;
    const event = fromEvents.find(pause => Math.abs(pause.start - start) <= 2);
    pauses.push({
      start,
      end: open ? time[count - 1] + 1 : time[i],
      open,
      manual: event?.manual ?? false,
      endManual: event?.endManual ?? false,
    });
  }
  return pauses;
}

/** Marks the samples that are outside of all pauses with 1, the others with 0. */
export function activeSamples(time: Float64Array, pauses: Pause[]): Uint8Array {
  const active = new Uint8Array(time.length).fill(1);
  for (const pause of pauses) {
    const end = pause.open ? time.length : sampleIndexAt(time, pause.end);
    active.fill(0, sampleIndexAt(time, pause.start), end);
  }
  return active;
}

function calculateEstimates(samples: Samples): Estimates {
  const hasCalories = (i: number) => samples.calories[i] !== MISSING;
  let calories = 0;
  let joules = 0;
  let seconds = 0;
  for (let i = 1; i < samples.count; i++) {
    if (!isCounted(samples, i) || !hasCalories(i) || !hasCalories(i - 1)) continue;
    calories += samples.calories[i] - samples.calories[i - 1];
    joules += valueOrZero(samples.power[i]);
    seconds++;
  }
  return { wheelFactor: calculateWheelFactor(samples), calories, joules, seconds };
}

/**
 * Compares the distance of the device with speed × time, minute by minute, and takes the median.
 */
function calculateWheelFactor(samples: Samples): number {
  const MIN_METRES = 120;
  const steps = recordedSteps(samples.distance);
  const ratios: number[] = [];
  let seconds = 0;
  let distance = 0;
  let speedSum = 0;

  const closeMinute = () => {
    if (speedSum / 1000 > MIN_METRES) ratios.push(distance / (speedSum / 10));
    seconds = 0;
    distance = 0;
    speedSum = 0;
  };
  for (let i = 1; i < samples.count; i++) {
    if (!isCounted(samples, i)) continue;
    distance += steps[i];
    speedSum += valueOrZero(samples.speed[i]);
    seconds++;
    if (seconds === 60) closeMinute();
  }
  closeMinute();

  ratios.sort((a, b) => a - b);
  return ratios.length ? ratios[ratios.length >> 1] : 1;
}

/** Whether the device counted the distance from the sample before to this one. */
function isCounted({ active, distance }: Samples, i: number): boolean {
  return (
    active[i] === 1 && active[i - 1] === 1 && distance[i] !== MISSING && distance[i - 1] !== MISSING
  );
}

const valueOrZero = (value: number) => (value === MISSING ? 0 : value);

/** The totals that the device stored in the file. */
export function storedTotals(file: FitFile): Totals {
  const totals: Totals = { distance: 0, timer: 0, elapsed: 0, calories: 0, ascent: 0 };
  for (const i of file.find(MessageType.session)) {
    const session = file.message(i);
    totals.distance += (session.get(SessionField.distance) ?? 0) / 100;
    totals.timer += (session.get(SessionField.timer) ?? 0) / 1000;
    totals.elapsed += (session.get(SessionField.elapsed) ?? 0) / 1000;
    totals.calories += session.get(SessionField.calories) ?? 0;
    totals.ascent += session.get(SessionField.ascent) ?? 0;
  }
  return totals;
}

export const toUnixTime = (fitTime: number) => fitTime + FIT_EPOCH;
