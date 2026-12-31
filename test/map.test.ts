import { expect, test, vi } from 'vitest';
import { synthRide } from '../src/demo/synth';
import { Engine } from '../src/engine/engine';
import { BOX } from '../src/engine/route';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { flight } = await import('../src/ui/motion');

test('each level of the route keeps its distance between points, and its boxes contain them', () => {
  const bytes = synthRide({
    seconds: 9000,
    start: '2026-06-14T09:12:00',
    utcOffset: 7200,
    stops: [
      { at: 700, rest: 35 },
      { at: 4300, rest: 300, forgot: 400 },
    ],
  });
  const { x, y, w, h, points, levels } = new Engine().open('ride.fit', bytes).route;
  expect(levels[0].at.length).toBe(points);

  for (const { gap, at, box } of levels) {
    for (let i = 0; i < at.length; i++) {
      const point = at[i];
      if (i) {
        const previous = at[i - 1];
        expect(point).toBeGreaterThan(previous);
        expect(Math.hypot(x[point] - x[previous], y[point] - y[previous])).toBeGreaterThanOrEqual(
          gap,
        );
      }
      const [west, north, east, south] = box.subarray(Math.floor(i / BOX) * 4);
      expect(x[point] >= west && x[point] <= east && y[point] >= north && y[point] <= south).toBe(
        true,
      );
      expect(Math.abs(x[point]) <= w + 1 && Math.abs(y[point]) <= h + 1).toBe(true);
    }
  }
});

test.each([
  { from: 60, to: 600, distance: 0 },
  { from: 500, to: 90, distance: 40000 },
  { from: 3600, to: 60, distance: 200 },
  { from: 90, to: 90, distance: 5000 },
  { from: 50000, to: 120, distance: 30000 },
])('a flight over $distance s from a view of $from s to one of $to s', ({ from, to, distance }) => {
  const { at, length } = flight(from, to, distance);
  const [startPlace, startWidth] = at(0);
  const [endPlace, endWidth] = at(1);
  expect(startPlace).toBeCloseTo(0, 6);
  expect(startWidth / from).toBeCloseTo(1, 6);
  expect(endPlace).toBeCloseTo(1, 6);
  expect(endWidth / to).toBeCloseTo(1, 6);
  expect(length).toBeGreaterThan(0);

  const steps = Array.from({ length: 101 }, (_, i) => at(i / 100));
  const places = steps.map(([place]) => place);
  places.slice(1).forEach((place, i) => expect(place).toBeGreaterThanOrEqual(places[i] - 1e-9));
  const isLongWay = distance > 5 * Math.max(from, to);
  if (isLongWay) expect(Math.max(...steps.map(([, width]) => width))).toBeGreaterThan(distance / 3);
});
