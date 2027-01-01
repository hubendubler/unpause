import type { Pause } from '../../src/core/pauses';
import type { Ride } from '../../src/core/ride';

/** The recorded pause with the longest ride in it. */
export function forgottenPart({ found, recorded }: Pick<Ride, 'found' | 'recorded'>): {
  pause: Pause;
  /** Index of the pause in `recorded`. */
  source: number;
  /** Time at which the rider sets off, in FIT seconds like all times. */
  rideStart: number;
} {
  const longest = found.reduce((a, b) => (b.movement.metres > a.movement.metres ? b : a));
  const { pause: source, movement } = longest;
  return { pause: recorded[source], source, rideStart: movement.start };
}
