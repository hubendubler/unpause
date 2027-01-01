/** The app's engine with a made-up ride. It also answers the questions that the examples have. */

import { FitFile } from '../../src/core/fit-file';
import type { Pause } from '../../src/core/pauses';
import { planRepair } from '../../src/core/repair';
import { readRide } from '../../src/core/ride';
import { type SynthOptions, synthRide } from '../../src/demo/synth';
import { Engine, type OpenRide } from '../../src/engine/engine';
import { type Beginning, readBeginning } from './beginning';
import { type Comparison, compareRecords } from './comparison';
import { countEdits, type EditCounts } from './count-edits';
import { measureSteps, type Steps } from './steps';

const NAME = 'made-up-ride.fit';

export interface SaveReport {
  /** Size of the new file in bytes. */
  size: number;
  /** Milliseconds for creating and checking it. */
  duration: number;
  counts: EditCounts;
}

export class ExampleEngine {
  private readonly engine = new Engine();
  private bytes: Uint8Array = new Uint8Array();

  /** Creates a ride and opens it. */
  open(options: SynthOptions): OpenRide {
    this.bytes = synthRide(options);
    return this.engine.open(NAME, this.bytes, true);
  }

  /** Opens the same ride again and again for some milliseconds. Returns how often. */
  keepOpening(duration: number): number {
    const end = performance.now() + duration;
    let count = 0;
    while (performance.now() < end) {
      new Engine().open(NAME, this.bytes, true);
      count++;
    }
    return count;
  }

  save(pauses: Pause[]): SaveReport {
    const start = performance.now();
    const { bytes } = this.engine.save(pauses);
    const duration = performance.now() - start;

    const file = new FitFile(this.bytes);
    const { edits } = planRepair(file, readRide(file), pauses);
    return { size: bytes.length, duration, counts: countEdits(file, edits) };
  }

  /** Compares the recording with the repaired file. */
  compare(): Comparison {
    const file = new FitFile(this.bytes);
    const pauses = readRide(file).suggested.flat();
    return compareRecords(file, new FitFile(this.engine.save(pauses).bytes));
  }

  readBeginning(): Beginning {
    return readBeginning(new FitFile(this.bytes));
  }

  measureSteps(options: SynthOptions): Steps {
    return measureSteps(synthRide(options));
  }
}
