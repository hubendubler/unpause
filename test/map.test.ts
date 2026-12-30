import { expect, test, vi } from 'vitest';
import { synthRide } from '../src/demo/synth';
import { BOX, Engine } from '../src/engine/engine';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { flight } = await import('../src/ui/motion');

test('the route thins out level by level, and its boxes hold all of it', () => {
  const { x, y, w, h, points, levels } = new Engine().open('x', synthRide({ seconds: 9000, start: '2026-06-14T09:12:00', utcOffset: 7200, stops: [{ at: 700, rest: 35 }, { at: 4300, rest: 300, forgot: 400 }] })).route;
  expect(levels[0].at.length).toBe(points);
  for (const { gap, at, box } of levels) {
    for (let i = 0; i < at.length; i++) {
      const t = at[i], b = Math.floor(i / BOX) * 4;
      if (i) expect(t).toBeGreaterThan(at[i - 1]);
      if (i && gap) expect(Math.hypot(x[t] - x[at[i - 1]], y[t] - y[at[i - 1]])).toBeGreaterThanOrEqual(gap);
      expect(x[t] >= box[b] && x[t] <= box[b + 2] && y[t] >= box[b + 1] && y[t] <= box[b + 3]).toBe(true);
      expect(Math.abs(x[t]) <= w + 1 && Math.abs(y[t]) <= h + 1).toBe(true);
    }
  }
});

test('a trip along the timeline starts and ends exactly, and zooms out on long ways', () => {
  for (const [w0, w1, way] of [[60, 600, 0], [500, 90, 40000], [3600, 60, 200], [90, 90, 5000], [50000, 120, 30000]]) {
    const { at, length } = flight(w0, w1, way), [k0, a] = at(0), [k1, b] = at(1);
    expect(k0).toBeCloseTo(0, 6); expect(a / w0).toBeCloseTo(1, 6);
    expect(k1).toBeCloseTo(1, 6); expect(b / w1).toBeCloseTo(1, 6);
    expect(length).toBeGreaterThan(0);
    let last = 0, widest = 0;
    for (let i = 0; i <= 100; i++) { const [k, w] = at(i / 100); expect(k).toBeGreaterThanOrEqual(last - 1e-9); last = k; widest = Math.max(widest, w); }
    if (way > 5 * Math.max(w0, w1)) expect(widest).toBeGreaterThan(way / 3);
  }
});
