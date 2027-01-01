/** The speed of a ride at several levels of detail, so that it can be drawn quickly at any zoom. */

import { MISSING, type Samples } from '../core/samples';

export interface SpeedCurve {
  /**
   * Speeds in m/s. Level 0 has one value per second, and each further level has half as many
   * values.
   */
  levels: Float32Array[];
  /** The upper end of the scale in m/s. Single higher values are cut off. */
  top: number;
}

/** Levels with fewer values than this are not halved again. */
const SMALL_ENOUGH = 256;

export function createSpeedCurve({ count, time, speed }: Samples, seconds: number): SpeedCurve {
  const speeds = new Float32Array(seconds);
  for (let i = 0; i < count; i++) {
    speeds[time[i] - time[0]] = speed[i] === MISSING ? 0 : speed[i] / 1000;
  }
  return { levels: createLevels(speeds), top: findTop(speeds) };
}

function createLevels(values: Float32Array): Float32Array[] {
  const levels = [values];
  while (values.length > SMALL_ENOUGH) {
    values = halve(values);
    levels.push(values);
  }
  return levels;
}

/** Replaces each pair of neighbouring values with its average. */
export function halve(values: Float32Array): Float32Array {
  const halved = new Float32Array(Math.ceil(values.length / 2));
  for (let i = 0; i < halved.length; i++) {
    const first = values[2 * i];
    const second = values[2 * i + 1] ?? first;
    halved[i] = (first + second) / 2;
  }
  return halved;
}

/** Finds a speed that is exceeded in only 0.2 % of the moving time. It is at least 7 m/s. */
function findTop(speeds: Float32Array): number {
  const STEPS_PER_METRE = 10;
  const counts = new Uint32Array(400);
  let moving = 0;
  for (const speed of speeds) {
    if (speed <= 0.5) continue;
    const step = Math.min(counts.length - 1, Math.floor(speed * STEPS_PER_METRE));
    counts[step]++;
    moving++;
  }

  let faster = 0;
  for (let step = counts.length - 1; step >= 0; step--) {
    faster += counts[step];
    if (faster > moving * 0.002) return Math.max(7, (step + 1) / STEPS_PER_METRE);
  }
  return 7;
}
