/**
 * Draws the route with its pauses, marks and labels. The street map below it is a separate canvas.
 */

import type { OpenRide } from '../../engine/engine';
import { clock, miles, short, speed, speedUnit, when } from '../format';
import { clamp } from '../motion';
import { hover } from '../painters';
import { held } from '../pause-drag';
import { restoredRanges, ridingRanges, shownPauses } from '../stage';
import { dragging, selected } from '../store';
import { FONT, YELLOW } from '../theme';
import { view, zoomed } from '../view';
import type { Camera } from './camera';
import type { MapMarks, PlacedMark } from './marks';
import { type Point, realMetresAt } from './projection';
import type { RouteView } from './route-view';

/** The colours depend on the theme. */
export interface MapColours {
  ink: string;
  paper: string;
  /** For the parts of the route that the timeline does not show. */
  quiet: string;
}

interface LineStyle {
  colour: string;
  width: number;
  dash?: number[];
  opacity?: number;
}

const METRES_PER_MILE = 1609.344;
const METRES_PER_FOOT = 0.3048;

export class MapPainter {
  pixelRatio = 1;
  colours: MapColours = { ink: '#000', paper: '#fff', quiet: '#888' };
  hasStreetMap = false;
  /** Whether the mark for the pointer has a label with the time and speed. */
  labelsPointer = false;

  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly camera: Camera,
    private readonly marks: MapMarks,
  ) {}

  paint(openRide: OpenRide, routeView: RouteView) {
    const { context, camera, pixelRatio } = this;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, camera.width, camera.height);
    context.lineCap = 'round';
    // The points are too close to each other to see how the lines are joined, and this is the
    // fastest way.
    context.lineJoin = 'bevel';
    this.paintRoute(routeView);
    this.paintHeldPause(routeView);
    this.paintGaps(routeView);
    this.paintRestored(routeView);
    this.paintEnds(routeView);
    this.marks.update(routeView);
    this.paintMarks(openRide);
    this.paintGrips(openRide);
    this.paintPointer(openRide, routeView);
    this.paintScaleBar(routeView);
  }

  // --- lines -------------------------------------------------------------------------------------

  /** The part that the timeline shows is drawn in ink, the rest of the route in grey. */
  private paintRoute(routeView: RouteView) {
    const { ink, paper, quiet } = this.colours;
    const inView = new Path2D();
    const outOfView = new Path2D();
    const showsWholeRide = !zoomed.peek();
    for (const { from, to } of ridingRanges()) {
      if (showsWholeRide || to <= view.from || from >= view.to) {
        routeView.trace(outOfView, from, to);
        continue;
      }
      if (from < view.from) routeView.trace(outOfView, from, view.from + 1);
      if (to > view.to) routeView.trace(outOfView, view.to - 1, to);
      routeView.trace(inView, Math.max(from, view.from), Math.min(to, view.to));
    }

    if (this.hasStreetMap) {
      const outline = new Path2D(outOfView);
      outline.addPath(inView);
      this.stroke(outline, { colour: paper, width: 7, opacity: 0.85 });
    }
    this.stroke(outOfView, { colour: showsWholeRide ? ink : quiet, width: 3 });
    this.stroke(inView, { colour: ink, width: 3.5 });
  }

  /**
   * While the end of a pause is dragged, dots show where the rider was during the recorded pause.
   */
  private paintHeldPause(routeView: RouteView) {
    const pause = held.peek();
    if (!pause) return;
    const path = new Path2D();
    routeView.trace(path, pause.from, pause.to);
    this.stroke(path, { colour: this.colours.ink, width: 2.5, dash: [0.1, 6], opacity: 0.7 });
  }

  /**
   * Connects both ends of each pause with a straight line, if the rider was somewhere else
   * afterwards. Other apps show the same line when they read the repaired file.
   */
  private paintGaps(routeView: RouteView) {
    const path = new Path2D();
    for (const { from, to, opacity, open } of shownPauses) {
      if (opacity <= 0.5 || open) continue;
      const start = routeView.pointBefore(Math.ceil(from));
      const end = routeView.pointAfter(Math.floor(to));
      if (Math.hypot(start.x - end.x, start.y - end.y) < 5) continue;
      path.moveTo(start.x, start.y);
      path.lineTo(end.x, end.y);
    }
    const { ink, paper } = this.colours;
    if (this.hasStreetMap) this.stroke(path, { colour: paper, width: 7, opacity: 0.85 });
    this.stroke(path, { colour: ink, width: 2.5, dash: [8, 7] });
  }

  private paintRestored(routeView: RouteView) {
    const path = new Path2D();
    for (const { from, to } of restoredRanges()) routeView.trace(path, from - 1, to + 1);
    this.stroke(path, { colour: '#000', width: 8 });
    this.stroke(path, { colour: YELLOW, width: 5 });
  }

  private paintEnds(routeView: RouteView) {
    const { ink, paper } = this.colours;
    this.paintDot(routeView.end, 6, ink, paper);
    this.paintDot(routeView.start, 6, paper, ink);
  }

  private stroke(path: Path2D, { colour, width, dash = [], opacity = 1 }: LineStyle) {
    const { context } = this;
    context.globalAlpha = opacity;
    context.strokeStyle = colour;
    context.lineWidth = width;
    context.setLineDash(dash);
    context.stroke(path);
    context.setLineDash([]);
    context.globalAlpha = 1;
  }

  // --- marks and labels --------------------------------------------------------------------------

  private paintMarks(openRide: OpenRide) {
    const { placed, hovered } = this.marks;
    // The most important marks are painted last, on top of the others.
    for (const item of [...placed].reverse()) {
      this.paintMark(item, item.mark === hovered ? item.radius + 2 : item.radius);
    }

    const labelled =
      placed.find(({ mark }) => mark === hovered) ?? placed.find(({ isSelected }) => isSelected);
    if (!labelled) return;
    const { kind, from, to } = labelled.mark;
    const length = `${kind === 'stop' ? 'Stopped' : 'Paused'} ${short(to - from)}`;
    const isHovered = labelled.mark === hovered;
    const time = isHovered ? `, ${when(openRide, openRide.t0 + from, false)}` : '';
    this.paintLabel(length + time, labelled, 'below');
  }

  /** Pauses get the usual symbol with two bars, stops a square. */
  private paintMark({ x, y, mark }: PlacedMark, radius: number) {
    const { context } = this;
    this.paintDot({ x, y }, radius, mark.kind === 'found' ? YELLOW : '#fff', '#000', 2);
    context.fillStyle = '#000';
    if (mark.kind === 'stop') {
      const size = radius * 0.66;
      context.fillRect(x - radius * 0.33, y - radius * 0.33, size, size);
      return;
    }
    const barWidth = radius * 0.24;
    const barHeight = radius * 0.84;
    for (const side of [-1, 1]) {
      const barX = x + side * radius * 0.24 - radius * 0.12;
      context.fillRect(barX, y - radius * 0.42, barWidth, barHeight);
    }
  }

  private paintGrips(openRide: OpenRide) {
    const heldEdge = held.peek()?.edge;
    for (const grip of this.marks.grips) {
      this.paintDot(grip, grip.edge === heldEdge ? 12 : 10, '#fff', '#000');
      this.paintDot(grip, 2.5, '#000', '#000', 1);
    }
    const heldGrip = this.marks.grips.find(({ edge }) => edge === heldEdge);
    const pause = shownPauses.find(({ id }) => id === selected.peek());
    if (!heldGrip || !pause) return;
    const second = heldGrip.edge === 'start' ? pause.from : pause.to;
    this.paintLabel(clock(openRide, openRide.t0 + second), heldGrip, 'above');
  }

  /**
   * Marks the place that belongs to the second under the pointer, on the map or on the timeline.
   */
  private paintPointer(openRide: OpenRide, routeView: RouteView) {
    if (hover.second === null || this.marks.hovered || dragging.peek()) return;
    const second = clamp(Math.floor(hover.second), 0, openRide.length - 1);
    const point = routeView.pointAfter(second);
    this.paintDot(point, 6.5, this.colours.ink, this.colours.paper);
    if (!this.labelsPointer) return;
    const time = when(openRide, openRide.t0 + second);
    const currentSpeed = `${speed(openRide.speed.levels[0][second])} ${speedUnit()}`;
    this.paintLabel(`${time}   ${currentSpeed}`, point, 'above');
  }

  private paintDot({ x, y }: Point, radius: number, fill: string, outline: string, width = 2.5) {
    const { context } = this;
    context.beginPath();
    context.arc(x, y, radius, 0, 7);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = outline;
    context.lineWidth = width;
    context.stroke();
  }

  private paintLabel(text: string, point: Point, side: 'above' | 'below') {
    const { context, camera } = this;
    context.font = `600 14px ${FONT}`;
    const halfWidth = context.measureText(text).width / 2 + 9;
    const bottom = camera.height - camera.hiddenHeight;
    const fitsBelow = point.y + 46 < bottom;
    const labelY = side === 'below' && fitsBelow ? point.y + 30 : point.y - 30;
    const x = clamp(point.x, halfWidth + 4, camera.width - halfWidth - 4);
    const y = clamp(labelY, 17, bottom - 17);
    context.fillStyle = '#101112';
    context.beginPath();
    context.roundRect(x - halfWidth, y - 13, halfWidth * 2, 26, 6);
    context.fill();
    context.fillStyle = '#fff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, x, y + 0.5);
  }

  // --- scale bar ---------------------------------------------------------------------------------

  private paintScaleBar({ route }: RouteView) {
    const { context, camera } = this;
    const { ink, paper } = this.colours;
    const pixelsPerMetre = camera.scale / realMetresAt(route, camera.centre);
    const { text, metres } = chooseScaleLength(104 / pixelsPerMetre);
    const x = 12.5;
    const right = x + metres * pixelsPerMetre;
    // On a narrow map, the credit for the street map is below the scale bar.
    const isAboveCredit = this.hasStreetMap && camera.width < 520;
    const y = camera.height - camera.hiddenHeight - (isAboveCredit ? 35.5 : 13.5);

    context.beginPath();
    context.moveTo(x, y - 6);
    context.lineTo(x, y);
    context.lineTo(right, y);
    context.lineTo(right, y - 6);
    context.lineCap = 'butt';
    context.lineJoin = 'miter';
    context.strokeStyle = paper;
    context.lineWidth = 4;
    context.stroke();
    context.strokeStyle = ink;
    context.lineWidth = 1.5;
    context.stroke();

    context.font = `500 13px ${FONT}`;
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    context.lineJoin = 'round';
    context.strokeStyle = paper;
    context.lineWidth = 3.5;
    context.strokeText(text, x + 5, y - 6);
    context.fillStyle = ink;
    context.fillText(text, x + 5, y - 6);
  }
}

/**
 * Returns the longest round distance (1, 2 or 5 with zeros) that is not longer than `maxMetres`.
 */
function chooseScaleLength(maxMetres: number): { text: string; metres: number } {
  let unit = 'm';
  let metresPerUnit = 1;
  if (miles.peek()) {
    const usesMiles = maxMetres > 1609;
    unit = usesMiles ? 'mi' : 'ft';
    metresPerUnit = usesMiles ? METRES_PER_MILE : METRES_PER_FOOT;
  }
  const max = maxMetres / metresPerUnit;
  const powerOfTen = 10 ** Math.floor(Math.log10(max));
  const factor = [5, 2, 1].find(candidate => candidate * powerOfTen <= max)!;
  const length = factor * powerOfTen;
  const isKilometres = unit === 'm' && length >= 1000;
  const text = isKilometres ? `${length / 1000} km` : `${length} ${unit}`;
  return { text, metres: length * metresPerUnit };
}
