/** The three pictures on the billboard: small versions of the timeline, the overview and the map. */

import { SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { type Point, rectangle } from '../drawing/shapes';

/** What the pictures show. */
export interface PageState {
  /** Where the pause begins, as a share of the ride. */
  pause: number;
  /** How often the map was moved. */
  map: number;
}

/** The length of the pause, as a share of the ride. */
const PAUSE_LENGTH = 0.2;

export function drawTimeline(pen: Pen, width: number, height: number, { pause }: PageState) {
  const curve = createCurve(width, height, 18);
  fillBelow(pen, curve, height - 2, pen.colours.yellow);
  pen.curve(curve, { width: 1.8 });
  drawPause(pen, pause * width, width, height);
}

export function drawOverview(pen: Pen, width: number, height: number, { pause }: PageState) {
  const curve = createCurve(width, height, 6);
  fillBelow(pen, curve, height - 2, pen.colours.grey);
  pen.curve(curve, { width: 1.3 });
  drawPause(pen, pause * width, width, height);
}

/** `space` is the distance from the curve to the top. */
function createCurve(width: number, height: number, space: number): Point[] {
  return Array.from({ length: 31 }, (_, i): Point => {
    const x = i / 30;
    const waves = 0.18 * Math.sin(x * 11) + 0.1 * Math.sin(x * 27 + 1) + 0.05 * Math.sin(x * 60);
    return [2 + x * (width - 4), height - 3 - (0.62 + waves) * (height - space)];
  });
}

function fillBelow(pen: Pen, curve: Point[], bottom: number, colour: string) {
  const [first, last] = [curve[0], curve[curve.length - 1]];
  pen.coverPolygon([...curve, [last[0], bottom], [first[0], bottom]], colour);
}

function drawPause(pen: Pen, x: number, width: number, height: number) {
  const end = x + PAUSE_LENGTH * width;
  const area = rectangle(x, 1, end, height - 1);
  pen.coverPolygon(area);
  pen.hatch(area, { angle: -0.95, gap: 6, stroke: { width: 1.4 }, loose: 0.6 });
  for (const edge of [x, end]) pen.line(edge, 0, edge, height, { width: 1.8 });
}

/** A round trip next to a river. */
export function drawMap(pen: Pen, width: number, height: number, { pause, map }: PageState) {
  const dx = Math.sin(map * 1.3) * 13;
  const dy = Math.sin(map * 2.1) * 9;
  const river: Point[] = [
    [2, height * 0.24 + dy],
    [width * 0.35 + dx, height * 0.36 + dy],
    [width * 0.6 + dx, height * 0.2 + dy],
    [width - 2, height * 0.3 + dy],
  ];
  pen.curve(river, { width: 6, colour: pen.colours.blue });

  const placeAt = (share: number): Point => {
    const angle = share * 2 * Math.PI + 2.4;
    const radius = 1 + 0.2 * Math.sin(angle * 3) + 0.1 * Math.cos(angle * 2);
    return [
      width / 2 + dx + Math.cos(angle) * radius * 34,
      height / 2 + dy + Math.sin(angle) * radius * 38,
    ];
  };
  pen.loop(
    Array.from({ length: 22 }, (_, i) => placeAt(i / 22)),
    { width: 2.2 },
  );
  const paused = Array.from({ length: 6 }, (_, i) => placeAt(pause + (i / 5) * PAUSE_LENGTH));
  pen.curve(paused, { width: 7 });
  pen.curve(paused, { width: 3.4, colour: SIGNAL_YELLOW });
}
