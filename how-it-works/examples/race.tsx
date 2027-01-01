/**
 * A race with the 100-hour ride. The cyclist looks the totals up in the prefix sums, and the walker
 * adds up all samples.
 */

import { useComputed, useSignal } from '@preact/signals';
import type { Pause } from '../../src/core/pauses';
import type { OpenRide } from '../../src/engine/engine';
import { liveTotals } from '../../src/engine/live';
import { whole } from '../../src/ui/format';
import { clamp } from '../../src/ui/motion';
import { useDrawing } from '../drawing/use-drawing';
import { addUp } from '../engine/add-up';
import { forgottenPart } from '../engine/forgotten-part';
import { loadLargeRide } from '../engine/large-ride';
import { RaceDrawing } from './race-drawing';

/** Part of the time that each of the two may calculate. The rest is left for the page. */
const SHARE = 0.35;
/** The walker needs about this many seconds. */
const DURATION = 4.5;
/**
 * The cyclist is drawn slower than he is. Otherwise he would be at the finish before you see him.
 * In seconds.
 */
const SHORTEST_RIDE = 0.9;
/** The competitors warm up in parts of this many seconds. */
const WARM_UP = 0.3;

/** Calculates the totals of a ride as often as possible. */
class Competitor {
  /** Number of calculations. */
  done = 0;
  /** Milliseconds for all of them. */
  private spent = 0;

  constructor(private readonly calculate: () => void) {}

  run(milliseconds: number, limit: number) {
    const start = performance.now();
    let now = start;
    while (this.done < limit && now - start < milliseconds) {
      this.calculate();
      this.done++;
      now = performance.now();
    }
    this.spent += now - start;
  }

  /** Milliseconds for one calculation. */
  get average() {
    return this.spent / this.done;
  }

  reset() {
    this.done = 0;
    this.spent = 0;
  }
}

class Competition {
  readonly cyclist: Competitor;
  readonly walker: Competitor;
  /** How often both have to calculate the totals. This is 0 until they have warmed up. */
  rounds = 0;
  /** Since the race or the current part of the warm-up has begun. */
  private seconds = 0;
  /** What one calculation of the walker took in the last part of the warm-up. */
  private lastAverage = Infinity;

  constructor(openRide: OpenRide) {
    this.cyclist = new Competitor(createTask(openRide, liveTotals));
    this.walker = new Competitor(createTask(openRide, addUp));
  }

  /** Calculates for one frame. */
  step(seconds: number) {
    const milliseconds = clamp(seconds * 1000 * SHARE, 1, 6);
    const limit = this.rounds || Infinity;
    this.cyclist.run(milliseconds, limit);
    this.walker.run(milliseconds, limit);
    this.seconds += seconds;
    if (!this.rounds && this.seconds >= WARM_UP) this.endWarmUp();
  }

  /**
   * The first calculations are much slower, because the browser has not optimised the code yet. So
   * the race only begins when the time for a calculation doesn't get shorter any more.
   */
  private endWarmUp() {
    const { average } = this.walker;
    const isReady = average > this.lastAverage * 0.85;
    this.lastAverage = average;
    if (isReady) {
      const possible = (DURATION * 1000 * SHARE) / average;
      this.rounds = Math.max(50, Math.round(possible / 50) * 50);
    }
    this.seconds = 0;
    this.cyclist.reset();
    this.walker.reset();
  }

  /** How far the cyclist is in the drawing, from 0 to 1. */
  get cyclistShare() {
    if (!this.rounds) return 0;
    return Math.min(this.cyclist.done / this.rounds, this.seconds / SHORTEST_RIDE);
  }

  get walkerShare() {
    return this.rounds && this.walker.done / this.rounds;
  }
}

/** The task is to calculate the totals, with another end of the forgotten pause every time. */
function createTask(
  openRide: OpenRide,
  calculate: (openRide: OpenRide, pauses: Pause[], ascent: number) => unknown,
): () => void {
  const { source, pause, rideStart } = forgottenPart(openRide.ride);
  const list = openRide.ride.recorded.map(item => ({ ...item }));
  const length = pause.end - rideStart;
  let round = 0;
  return () => {
    round++;
    list[source].end = rideStart + ((round * 97) % length);
    calculate(openRide, list, openRide.stored.ascent);
  };
}

type State = 'ready' | 'loading' | 'running' | 'finished';

export function Race() {
  const state = useSignal<State>('ready');
  const rounds = useSignal(0);
  /** Milliseconds for one calculation. */
  const result = useSignal({ cyclist: 0, walker: 0 });
  const isBusy = useComputed(() => state.value === 'loading' || state.value === 'running');

  const start = async () => {
    if (isBusy.value) return;
    const scene = drawing.current!;
    state.value = 'loading';
    const openRide = await loadLargeRide();
    const race = new Competition(openRide);
    state.value = 'running';
    rounds.value = 0;
    scene.setPlayback({ isSmooth: true, isRequested: true });
    scene.onFrame = seconds => {
      race.step(seconds);
      rounds.value = race.rounds;
      scene.cyclistShare = race.cyclistShare;
      scene.walkerShare = race.walkerShare;
      scene.samples = race.rounds && race.walker.done * openRide.ride.samples.count;
      if (scene.walkerShare < 1) return;
      result.value = { cyclist: race.cyclist.average, walker: race.walker.average };
      state.value = 'finished';
      scene.onFrame = null;
      scene.setPlayback({ isSmooth: false, isRequested: false });
    };
  };

  const [canvas, drawing] = useDrawing(element => {
    const race = new RaceDrawing(element);
    race.onFirstView = start;
    return race;
  });

  const { cyclist, walker } = result.value;
  const introduction = 'The race runs on your computer, with the same code as the app.';
  const texts: Record<State, string> = {
    ready: introduction,
    loading: 'Creating the ride of 100 hours …',
    running: rounds.value
      ? `Both have to calculate the totals ${whole(rounds.value)} times.`
      : introduction,
    finished: `One calculation took ${formatTime(cyclist)} with prefix sums and ${formatTime(walker)} without them. That is ${whole(walker / cyclist)} times as long.`,
  };
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="Two roads to the same finish. A cyclist stands on the upper road, which has kilometre stones and the label prefix sums. A walker stands on the lower road, which has a mark for every sample and the label adding up."
      />
      <p class="caption" aria-live="polite">
        {texts[state.value]}
      </p>
      <div class="actions">
        <button type="button" class="action main" disabled={isBusy.value} onClick={start}>
          {state.value === 'ready' ? 'Start the race' : 'Replay'}
        </button>
      </div>
    </>
  );
}

const formatTime = (milliseconds: number) =>
  `${milliseconds.toFixed(milliseconds < 0.1 ? 2 : 1)} ms`;
