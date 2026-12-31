/** Describes in a sentence or two what the app has found in a ride. */

import type { OpenRide } from '../../engine/engine';
import { reach, words } from '../format';
import { forgotten, lead, stops } from '../store';

/** Returns `one` for a single item, otherwise the number followed by `several`. */
export function countOf(count: number, one: string, several: string): string {
  return count === 1 ? one : `${count} ${several}`;
}

export interface Finding {
  title: string;
  text: string;
}

export function describeFinding({ ride }: OpenRide): Finding {
  if (lead.value === 'ridden') return describeRiding();
  if (lead.value === 'stops') return describeStops();
  if (ride.found.length) {
    return {
      title: 'No forgotten pause in this ride',
      text: 'One pause holds movement that does not look like riding. Have a look at it below.',
    };
  }
  if (!ride.recorded.length) {
    return {
      title: 'This ride has no pauses',
      text: 'The timer ran from start to finish. You can add a pause below.',
    };
  }
  return {
    title: 'No forgotten pause in this ride',
    text: 'Every pause fits a real stop. You can still change them below.',
  };
}

function countForgotten(): { count: number; metres: number } {
  const certain = forgotten.value.filter(group => group.sure);
  return { count: certain.length, metres: certain.reduce((sum, { metres }) => sum + metres, 0) };
}

function describeRiding(): Finding {
  const { count, metres } = countForgotten();
  const stopCount = stops.value.length;
  let text =
    count === 1
      ? 'The ride below already counts it. Check the pause, then save.'
      : 'The ride below already counts all of it. Check the pauses, then save.';
  if (stopCount) {
    text += ` The timer also ran on through ${countOf(stopCount, 'a long stop', 'long stops')}, listed below.`;
  }
  const during = count === 1 ? 'while paused' : `during ${count} pauses`;
  return { title: `You rode ${reach(metres)} ${during}`, text };
}

function describeStops(): Finding {
  const { count, metres } = countForgotten();
  const stopCount = stops.value.length;
  const duration = words(stops.value.reduce((sum, { start, end }) => sum + end - start, 0));
  let text =
    stopCount === 1
      ? `It lasted ${duration}. Pause it if it should not count.`
      : `They add up to ${duration}. Pause the ones that should not count.`;
  if (count) {
    text += ` You also rode ${reach(metres)} before pressing resume. The ride already counts that.`;
  }
  return {
    title: `The timer ran on through ${countOf(stopCount, 'a long stop', 'long stops')}`,
    text,
  };
}
