/**
 * Opens and repairs rides. Runs in a web worker, or on the page itself where workers are not
 * allowed.
 */

import { FitFile, MessageType } from '../core/fit-file';
import type { Pause } from '../core/pauses';
import { repair, type Repaired } from '../core/repair';
import { readRide, type Ride, storedTotals, type Totals, toUnixTime } from '../core/ride';
import type { Samples } from '../core/samples';
import { SummaryField } from '../core/summary';
import { verify } from '../core/verify';
import { type SynthOptions, synthRide } from '../demo/synth';
import { type LiveData, prepareLiveTotals } from './live';
import { createRoute, type RouteData } from './route';
import { createSpeedCurve, type SpeedCurve } from './speed-curve';

/** The columns that the page needs to update the totals. */
export type PageSamples = Pick<Samples, 'count' | 'time' | 'active' | 'altitude' | 'ascent'>;

/** An opened ride with everything that the page needs to show and edit it. */
export interface OpenRide {
  name: string;
  ride: Omit<Ride, 'samples'> & { samples: PageSamples };
  live: LiveData;
  /** The totals in the file. */
  stored: Totals;
  speed: SpeedCurve;
  route: RouteData;
  /** Time of the first sample in FIT seconds. */
  t0: number;
  /** Local time of the first sample, in seconds since 1970. */
  localStart: number;
  /** Seconds from the first to the last sample, including pauses. */
  length: number;
  /** The ride cannot end before this time, because its last lap begins here. In FIT seconds. */
  minEnd: number;
  madeUp: boolean;
}

/** The ride behind the button "Try a made-up ride". */
export const SAMPLE_RIDE: SynthOptions = {
  seconds: 6600,
  start: '2026-06-14T09:12:00',
  utcOffset: 7200,
  seed: 11,
  stops: [
    { at: 610, rest: 31 },
    { at: 1425, rest: 54 },
    { at: 2710, rest: 520, forgot: 560 },
    { at: 4980, rest: 24 },
    { at: 5790, rest: 67 },
  ],
};

export class Engine {
  private file: FitFile | null = null;
  private ride: Ride | null = null;

  open(name: string, bytes: Uint8Array, madeUp = false): OpenRide {
    const file = new FitFile(bytes);
    const ride = readRide(file);
    this.file = file;
    this.ride = ride;

    const { samples } = ride;
    const t0 = samples.time[0];
    const length = samples.time[samples.count - 1] - t0 + 1;
    const lapStarts = file
      .find(MessageType.lap)
      .map(i => file.message(i).get(SummaryField.startTime) ?? 0);
    return {
      name,
      madeUp,
      ride: { ...ride, samples: copyForPage(samples) },
      live: prepareLiveTotals(ride),
      stored: storedTotals(file),
      speed: createSpeedCurve(samples, length),
      route: createRoute(samples, length),
      t0,
      localStart: toUnixTime(t0) + ride.utcOffset,
      length,
      minEnd: Math.max(t0, ...lapStarts) + 1,
    };
  }

  openSample(): OpenRide {
    return this.open('made-up-ride.fit', synthRide(SAMPLE_RIDE), true);
  }

  save(pauses: Pause[]): Repaired {
    if (!this.file || !this.ride) throw new Error('no ride is open');
    const repaired = repair(this.file, this.ride, pauses);
    verify(this.file, pauses, repaired);
    return repaired;
  }
}

/**
 * The worker cannot use arrays any more after it has transferred them to the page, so the page gets
 * copies.
 */
function copyForPage({ count, time, active, altitude, ascent }: Samples): PageSamples {
  return {
    count,
    time: time.slice(),
    active: active.slice(),
    altitude: altitude.slice(),
    ascent: ascent.slice(),
  };
}
