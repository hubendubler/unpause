/** Rewrites a ride so that exactly the given pauses are paused. */

import {
  type Estimate,
  estimateAscent,
  estimateCalories,
  estimateDescent,
  estimateDistance,
  recalculate,
} from './counters';
import {
  type Definition,
  type Field,
  type FitFile,
  Message,
  MessageType,
  TIMESTAMP,
} from './fit-file';
import { type Edits, type Insertion, writeFit } from './fit-writer';
import { numberType } from './number-types';
import { mergeOverlapping, type Pause } from './pauses';
import {
  ActivityField,
  activeSamples,
  EventField,
  EventTrigger,
  type Ride,
  TIMER_EVENT,
  TimerEventType,
} from './ride';
import { type ClimbingFields, MISSING, RecordField, sampleIndexAt, type Samples } from './samples';
import { type Counters, SummaryField, updateSummaries } from './summary';

export interface Repaired {
  bytes: Uint8Array;
  /** Seconds that count now but did not before. */
  restored: number;
  /** Seconds that counted before but do not now. */
  removed: number;
}

const COUNTERS = ['distance', 'calories', 'ascent', 'descent'] as const;

export function repair(file: FitFile, ride: Ride, pauses: Pause[]): Repaired {
  const { edits, active } = planRepair(file, ride, pauses);
  const { samples } = ride;
  return {
    bytes: writeFit(file, edits),
    restored: active.filter((value, i) => value > samples.active[i]).length,
    removed: active.filter((value, i) => value < samples.active[i]).length,
  };
}

/** Finds out which messages have to change. `active` marks the samples that count afterwards. */
export function planRepair(
  file: FitFile,
  ride: Ride,
  wantedPauses: Pause[],
): { edits: Edits; active: Uint8Array } {
  const { samples } = ride;
  const pauses = mergeOverlapping(wantedPauses);
  const active = activeSamples(samples.time, pauses);
  const counters = recalculateCounters(ride, active);

  const replaced = moveEndOfRide(file, ride, pauses);
  updateSummaries(file, samples, active, counters, replaced);
  const { removed, inserted } = replaceTimerEvents(file, samples, pauses, replaced);
  const { definitionFor, adjust } = editRecords(file, ride, active, counters);
  return { edits: { replaced, removed, inserted, definitionFor, adjust }, active };
}

function recalculateCounters(
  { samples, estimates, climbingFields }: Ride,
  active: Uint8Array,
): Counters {
  const nothing: Estimate = () => 0;
  return {
    distance: recalculate(
      samples.distance,
      estimateDistance(samples, estimates),
      samples.active,
      active,
    ),
    calories: recalculate(
      samples.calories,
      estimateCalories(samples, estimates),
      samples.active,
      active,
    ),
    ascent: recalculate(
      samples.ascent,
      climbingFields.ascent ? estimateAscent(samples, active) : nothing,
      samples.active,
      active,
    ),
    descent: recalculate(
      samples.descent,
      climbingFields.descent ? estimateDescent(samples, active) : nothing,
      samples.active,
      active,
    ),
  };
}

/**
 * Turns records into paused records and the other way round where necessary, and corrects the
 * counters in them. Both message types have the same fields, so only the definition changes.
 */
function editRecords(
  file: FitFile,
  { samples, climbingFields }: Ride,
  active: Uint8Array,
  counters: Counters,
): Pick<Edits, 'definitionFor' | 'adjust'> {
  const sampleOfMessage = new Int32Array(file.messageCount).fill(-1);
  samples.message.forEach((message, i) => {
    sampleOfMessage[message] = i;
  });

  return {
    definitionFor(message) {
      const definition = file.definitionOf(message);
      const i = sampleOfMessage[message];
      if (i < 0 || active[i] === samples.active[i]) return definition;
      return file.withMessageType(
        definition,
        active[i] ? MessageType.record : MessageType.pausedRecord,
      );
    },
    adjust(message, view, offset) {
      const i = sampleOfMessage[message];
      if (i < 0) return;
      const definition = file.definitionOf(message);
      for (const counter of COUNTERS) {
        const value = samples[counter][i];
        const shift = counters[counter].shifts[i];
        if (!shift || value === MISSING) continue;
        const field = counterField(counter, definition, climbingFields);
        if (!field) continue;
        const { write } = numberType(field.typeCode)!;
        write(view, offset + field.offset, value + shift, definition.littleEndian);
      }
    },
  };
}

function counterField(
  counter: keyof Counters,
  definition: Definition,
  { ascent, descent }: ClimbingFields,
): Field | undefined {
  switch (counter) {
    case 'distance':
      return definition.field(RecordField.distance);
    case 'calories':
      return definition.field(RecordField.calories);
    case 'ascent':
      return ascent ? definition.developerField(ascent.developer, ascent.fieldNumber) : undefined;
    case 'descent':
      return descent
        ? definition.developerField(descent.developer, descent.fieldNumber)
        : undefined;
  }
}

/**
 * If a ride was ended while it was paused, the file says that it ended when the pause began.
 * If the beginning of this pause has moved, the messages at the end of the file need the new time.
 * Returns the changed messages by their number.
 */
function moveEndOfRide(
  file: FitFile,
  { samples, recorded }: Ride,
  pauses: Pause[],
): Map<number, Message> {
  const changed = new Map<number, Message>();
  const oldEnd = recorded.find(pause => pause.open)?.start;
  if (oldEnd === undefined) return changed;
  const newEnd = pauses.find(pause => pause.open)?.start ?? samples.time[samples.count - 1] + 1;
  const shift = newEnd - oldEnd;
  if (shift === 0) return changed;

  let elapsed: number | null = null;
  const lastSample = samples.message[samples.count - 1];
  for (const i of file.find(
    MessageType.lap,
    MessageType.session,
    MessageType.activity,
    MessageType.event,
  )) {
    if (i < lastSample) continue;
    const message = file.message(i);
    if (message.get(TIMESTAMP) !== oldEnd) continue;

    const add = (field: number, seconds: number) => {
      const value = message.get(field);
      if (value !== null) message.set(field, value + seconds);
    };
    const type = message.definition.messageType;
    const isSummary = type === MessageType.lap || type === MessageType.session;
    add(TIMESTAMP, shift);
    if (type === MessageType.session) elapsed = message.get(SummaryField.elapsed);
    if (isSummary) add(SummaryField.elapsed, shift * 1000);
    if (type === MessageType.activity) {
      add(ActivityField.localTime, shift);
      // A Wahoo stores the elapsed time here, although the field is meant for the timer.
      if (message.get(ActivityField.timer) === elapsed) add(ActivityField.timer, shift * 1000);
    }
    changed.set(i, message);
  }
  return changed;
}

/**
 * Removes the events that stop and start the timer at the wrong time, and adds those that are
 * missing.
 */
function replaceTimerEvents(
  file: FitFile,
  samples: Samples,
  pauses: Pause[],
  replaced: Map<number, Message>,
): Pick<Edits, 'removed' | 'inserted'> {
  const removed = new Set<number>();
  const timerEvents = file
    .find(MessageType.event)
    .filter(i => file.message(i).get(EventField.event) === TIMER_EVENT);
  if (!timerEvents.length) return { removed, inserted: [] };

  // All events that the pauses need. Those that are in the file already are taken out below.
  const missingStops = new Map(pauses.map(pause => [pause.start, pause]));
  const missingStarts = new Map(
    pauses.filter(pause => !pause.open).map(pause => [pause.end, pause]),
  );

  const recordedStops = timerEvents
    .map(i => file.message(i))
    .filter(event => event.get(EventField.type) === TimerEventType.stop);
  const recordedStopTimes = new Set(recordedStops.map(event => event.get(TIMESTAMP)));
  const lastTime = samples.time[samples.count - 1];
  const [startOfRide, ...events] = timerEvents;
  for (const i of events) {
    const event = file.message(i);
    const type = event.get(EventField.type);
    const time = (replaced.get(i) ?? event).get(TIMESTAMP)!;
    if (type === TimerEventType.start) {
      const isNeeded = missingStarts.delete(time);
      if (!isNeeded) removed.add(i);
    } else if (type === TimerEventType.stop) {
      const isNeeded = missingStops.delete(time);
      if (!isNeeded && time <= lastTime) removed.add(i);
    } else if (!recordedStopTimes.has(event.get(TIMESTAMP))) {
      // The event that ends the ride can also be the one that begins the last pause.
      missingStops.delete(time);
    }
  }

  const missing = [
    ...[...missingStarts].map(([time, pause]) => ({
      time,
      type: TimerEventType.start,
      manual: pause.endManual,
    })),
    ...[...missingStops].map(([time, pause]) => ({
      time,
      type: TimerEventType.stop,
      manual: pause.manual,
    })),
  ];
  // If one pause ends when the next one begins, the timer has to start before it stops again.
  missing.sort((a, b) => a.time - b.time || a.type - b.type);

  const template = file.message(startOfRide);
  const inserted = missing.map(({ time, type, manual }): Insertion => {
    const event = new Message(template.definition, template.bytes.slice());
    event.set(TIMESTAMP, time);
    event.set(EventField.type, type);
    event.set(EventField.trigger, manual ? EventTrigger.manual : EventTrigger.automatic);
    const i = sampleIndexAt(samples.time, time);
    return {
      before: i < samples.count ? samples.message[i] : samples.message[samples.count - 1] + 1,
      message: event,
    };
  });
  return { removed, inserted };
}
