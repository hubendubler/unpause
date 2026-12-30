import { expect, test } from 'vitest';
import { FitFile } from '../src/core/codec';
import { joined, type Pause } from '../src/core/pauses';
import { repair } from '../src/core/repair';
import { readRide, storedTotals } from '../src/core/ride';
import { random, synthRide } from '../src/demo/synth';
import { verify } from '../src/core/verify';
import { Engine } from '../src/engine/engine';
import { liveTotals } from '../src/engine/live';

export function agree(bytes: Uint8Array, rounds: number, seed: number) {
  const o = new Engine().open('x', bytes), file = new FitFile(bytes), ride = readRide(file), s = o.ride.samples, last = s.time[s.n - 1] + 1, rnd = random(seed);
  const open = o.ride.recorded.find(p => p.open);
  let worst = 0;
  for (let r = 0; r < rounds; r++) {
    let pauses: Pause[] = o.ride.recorded.map(p => ({ ...p }));
    for (let k = 0; k < 1 + rnd() * 4; k++) {
      const i = Math.floor(rnd() * pauses.length), p = pauses[i], kind = rnd();
      if (kind < 0.3) { if (pauses.length > 1 && !p.open) pauses.splice(i, 1); }
      else if (kind < 0.7) { p.start = Math.max(o.minEnd, s.time[0], p.start + Math.round((rnd() - 0.5) * 400)); if (!p.open) p.end = Math.max(p.start + 1, Math.min(last - 5, p.end + Math.round((rnd() - 0.5) * 400))); }
      else { const a = s.time[0] + Math.floor(rnd() * (s.n - 700)); pauses.push({ start: a, end: a + 1 + Math.floor(rnd() * 600), open: false, manual: true, endManual: true }); }
      pauses = joined(pauses.map(q => (q.open || q.end < last ? q : { ...q, end: last - 1 })));
    }
    if (open && !pauses.some(p => p.open)) pauses = joined([...pauses, open]);
    if (open && pauses.find(p => p.open)!.start < o.minEnd) continue;
    const live = liveTotals(o.ride, o.live, o.stored, pauses), fixed = repair(file, ride, pauses), t = storedTotals(new FitFile(fixed.bytes));
    verify(file, pauses, fixed);
    for (const key of ['distance', 'timer', 'elapsed', 'kcal', 'ascent'] as const) {
      worst = Math.max(worst, Math.abs(live[key] - t[key]));
      expect(live[key], `${key} in round ${r}`).toBeCloseTo(t[key], 1);
    }
  }
  return worst;
}

test('live totals equal the totals in the saved file, and every saved file passes its own check', () => {
  agree(synthRide({ seconds: 5400, start: '2026-06-14T09:12:00', utcOffset: 7200, stops: [{ at: 700, rest: 35 }, { at: 2400, rest: 300, forgot: 400 }, { at: 4300, rest: 22 }] }), 60, 5);
});

test('a file with other pauses than asked for does not pass', () => {
  const bytes = synthRide({ seconds: 1200, start: '2026-06-14T09:12:00', utcOffset: 7200, stops: [{ at: 700, rest: 35 }] }), file = new FitFile(bytes), ride = readRide(file);
  expect(() => verify(file, ride.recorded, repair(file, ride, ride.recorded))).not.toThrow();
  expect(() => verify(file, [], repair(file, ride, ride.recorded))).toThrow('not the ones asked for');
});
