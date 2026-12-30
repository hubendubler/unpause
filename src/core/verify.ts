/** A last look at a repaired file before it is handed over. */

import { FitFile } from './codec';
import { joined, type Pause } from './pauses';
import type { Repaired } from './repair';
import { readRide, storedTotals } from './ride';

/** Reads the file back. Throws unless it holds exactly the wanted pauses and samples, timer events and ride time agree. */
export function verify(original: FitFile, wanted: Pause[], fixed: Repaired): void {
  const file = new FitFile(fixed.bytes), { recorded, samples } = readRide(file), want = joined(wanted, false);
  if (recorded.length !== want.length || want.some((p, i) => p.start !== recorded[i].start || p.end !== recorded[i].end)) throw new Error('the pauses in the repaired file are not the ones asked for');
  const gained = storedTotals(file).timer - storedTotals(original).timer;
  if (Math.abs(gained - (fixed.restored - fixed.removed)) > 1) throw new Error('the ride time in the repaired file does not add up');
  for (let i = 1; i < samples.n; i++) if (samples.dist[i] < samples.dist[i - 1] && samples.dist[i] >= 0) throw new Error('the distance in the repaired file runs backwards');
}
