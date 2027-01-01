import { mix } from '../../src/ui/motion';
import { animate } from '../../src/ui/render-loop';
import { Drawing } from '../drawing/drawing';
import { SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { ellipse, type Point, rectangle, shape } from '../drawing/shapes';
import { cafe, restingCyclist, steam } from '../figures/cafe';
import { snoring } from '../figures/pause-pair';
import { person } from '../figures/person';
import { shadow } from '../figures/scenery';
import { Walker } from './walker';

/** Parts of the way per second. */
const STROLL = 0.42;
const HURRY = 0.85;

/** The page as a waiter and the worker as a cook. */
export class KitchenDrawing extends Drawing {
  override readonly startShare = 0.9;
  override isSmooth = true;
  /** Who is cooking at the moment. */
  cooking: 'worker' | 'page' | null = null;
  /** Where the finished dish is. */
  dish: 'cook' | 'hatch' | 'waiter' | 'table' | null = null;
  /** Walks between the stove and the hatch. */
  readonly cook = new Walker(0, 1.2);
  /** Walks between the hatch and the guest. */
  readonly waiter = new Walker(0.4, STROLL);
  /** The longest time between two frames, in milliseconds. */
  longestWait = 0;
  private isBusy = false;
  /** Seconds until the waiter walks on. */
  private rest = 0;
  /** Seconds. */
  private now = 0;

  /** Measures the time between the frames while the two are working. */
  startWork() {
    this.isBusy = true;
    this.waiter.speed = HURRY;
    this.longestWait = 0;
    let lastFrame: number | null = null;
    animate(now => {
      const wait = lastFrame === null ? 0 : now - lastFrame;
      lastFrame = now;
      this.longestWait = Math.max(this.longestWait, wait);
      this.move(Math.min(50, wait) / 1000);
      this.repaint();
      return this.isBusy;
    });
  }

  finishWork() {
    this.isBusy = false;
    this.waiter.speed = STROLL;
    this.rest = 1.2;
  }

  protected override onTick(seconds: number) {
    if (!this.isBusy) this.move(seconds);
  }

  private move(seconds: number) {
    const { cook, waiter } = this;
    this.now += seconds;
    cook.move(seconds);
    waiter.move(seconds);
    if (this.isBusy || waiter.isWalking) return;
    // While there is nothing to do, the waiter walks up and down.
    this.rest -= seconds;
    if (this.rest > 0) return;
    this.rest = 0.9;
    void waiter.walkTo(waiter.place > 0.5 ? 0 : 1);
  }

  // --- where everything is -----------------------------------------------------------------------

  private get isNarrow() {
    return this.width < 640;
  }

  protected heightFor() {
    return 236;
  }

  private get ground() {
    return this.height - 12;
  }

  private get places() {
    const { width, isNarrow } = this;
    const scale = isNarrow ? 0.84 : 1.08;
    const wall = Math.round(width * (isNarrow ? 0.43 : 0.4));
    const table = width - (isNarrow ? 36 : 92) * scale;
    return {
      scale,
      wall,
      stove: isNarrow ? 4 : 40,
      hatch: wall + (isNarrow ? 27 : 42) * scale,
      trolley: wall + (isNarrow ? 42 : 74) * scale,
      guest: table - (isNarrow ? 70 : 100) * scale,
      table,
    };
  }

  /** Where the waiter stands when he cooks at the trolley. */
  get placeAtTrolley() {
    const { hatch, guest, trolley, scale } = this.places;
    return (trolley + 76 * scale - hatch) / (guest - hatch);
  }

  // --- drawing -----------------------------------------------------------------------------------

  protected draw(pen: Pen) {
    const { ground, dish, cooking } = this;
    const { scale, stove, table, trolley } = this.places;
    this.drawRoom(pen);
    pen.at(stove, ground, () => drawStove(pen, this.now, cooking === 'worker'), { scale });
    this.drawCook(pen);
    pen.begin('guest');
    pen.at(table, ground, () => this.drawGuest(pen), { scale: scale * 0.92 });
    if (cooking === 'page') {
      const lettering = { size: 11, align: 'center', width: 2.4 } as const;
      pen.write('?', table - 34 * scale, ground - 112 * scale, lettering);
    }
    this.drawWaiter(pen, dish === 'waiter');
    pen.at(trolley, ground, () => drawTrolley(pen, this.now, cooking === 'page'), { scale });
  }

  /** The wall between the kitchen and the guests has a hatch for the dishes. */
  private drawRoom(pen: Pen) {
    const { width, ground, dish } = this;
    const { scale, wall } = this.places;
    const hatchTop = ground - 116 * scale;
    const shelf = ground - 54 * scale;
    pen.begin('room');
    pen.line(2, ground, width - 2, ground, { width: 2.4 });
    for (const x of [wall - 7, wall + 7]) {
      pen.line(x, 34, x, hatchTop, { width: 2.2 });
      pen.line(x, shelf, x, ground, { width: 2.2 });
    }
    const bricks = { gap: 6, stroke: { width: 1.1 }, loose: 1 };
    pen.hatch(rectangle(wall - 6, 36, wall + 6, hatchTop - 1), bricks);
    pen.hatch(rectangle(wall - 6, shelf + 2, wall + 6, ground - 2), bricks);
    pen.line(wall - 10, hatchTop, wall + 10, hatchTop, { width: 2.4 });
    pen.line(wall - 20, shelf, wall + 20, shelf, { width: 3.6 });
    const size = this.isNarrow ? 8.2 : 9.6;
    pen.write('worker', wall / 2, 22, { size, align: 'center', width: 2.1 });
    pen.write('page', (wall + width) / 2, 22, { size, align: 'center', width: 2.1 });
    if (dish === 'hatch') {
      pen.begin('dish');
      drawDish(pen, wall, shelf - 1, scale * 0.82);
    }
  }

  private drawCook(pen: Pen) {
    const { cook, cooking, dish, ground, now } = this;
    const { scale, stove, wall } = this.places;
    const x = mix(stove + 107 * scale, wall - 44 * scale, cook.place);
    const isAtStove = cook.place === 0 && !cook.isWalking;
    const look = { hat: 'chef', hasApron: true, colour: pen.colours.grey } as const;
    const walk = cook.isWalking ? cook.steps : undefined;
    const figure = () => {
      if (cooking === 'worker') {
        const stir = Math.sin(now * 12) * 3;
        person(pen, { ...look, rightHand: [18 + stir, -13], leftHand: [8, 15] });
        const spoonX = 42 + stir * 0.5;
        pen.line(26 + stir, -56, spoonX, -78, { width: 2.2 });
        pen.line(spoonX, -78, spoonX + 4, -70, { width: 2.2 });
      } else if (dish === 'cook') {
        person(pen, { ...look, mood: 'happy', walk, rightHand: [20, 6], leftHand: [22, 8] });
        drawDish(pen, 33, -38, 0.8);
      } else if (isAtStove) {
        person(pen, { ...look, mood: 'asleep', lean: Math.sin(now * 1.5) * 0.03 });
      } else {
        person(pen, { ...look, mood: 'happy', walk });
      }
    };
    pen.begin('cook');
    pen.at(
      x,
      ground,
      () => {
        shadow(pen, 0, 2, 34);
        pen.at(0, 0, figure, { flip: isAtStove || cook.isFacingLeft });
      },
      { scale },
    );
    if (isAtStove && !cooking) snoring(pen, x + 14, ground - 92 * scale, now);
  }

  private drawGuest(pen: Pen) {
    const hasDish = this.dish === 'table';
    cafe(pen);
    pen.at(-36, 0, () => restingCyclist(pen, hasDish ? this.now : 0));
    if (hasDish) drawDish(pen, 13, -36, 0.62);
  }

  /** The waiter takes the dishes to the guest, or cooks himself. */
  private drawWaiter(pen: Pen, hasDish: boolean) {
    const { waiter, ground, now } = this;
    const { scale, hatch, guest } = this.places;
    const isCooking = this.cooking === 'page';
    const look = { hasMoustache: true, hasApron: true, colour: pen.colours.yellow };
    const figure = () => {
      if (isCooking) {
        person(pen, { ...look, rightHand: [18 + Math.sin(now * 14) * 2, -9], leftHand: [14, 2] });
        return;
      }
      person(pen, {
        ...look,
        walk: waiter.isWalking ? waiter.steps : undefined,
        mood: hasDish ? 'happy' : 'awake',
        rightHand: [15, -13],
        leftHand: [-8, 17],
      });
      const tray = shape('11,-58 23,-57 35,-58.6');
      pen.curve(tray, { width: 2.6 });
      if (hasDish) drawDish(pen, 23, -58, 0.72);
    };
    pen.begin('waiter');
    pen.at(
      mix(hatch, guest, waiter.place),
      ground,
      () => {
        shadow(pen, 0, 2, 30);
        pen.at(0, 0, figure, { flip: isCooking || waiter.isFacingLeft });
      },
      { scale },
    );
  }
}

/** The stove of the cook, with a large pot. */
function drawStove(pen: Pen, time: number, isOn: boolean) {
  const { blue, grey } = pen.colours;
  pen.begin('stove');
  const front = rectangle(0, -44, 84, 0);
  pen.coverPolygon(front);
  pen.paperPolygon(front, grey, [2.4, 2]);
  pen.polygon(front, { width: 2.3 });
  pen.box(10, -33, 42, 25, 3, { width: 1.8 });
  for (const knob of [62, 74]) pen.circle(knob, -34, 3.4, { width: 1.6 });
  if (isOn) {
    for (const x of [28, 38, 48, 58]) {
      const flame: Point[] = [
        [x - 3, -46],
        [x, -53 - Math.sin(time * 17 + x) * 2],
        [x + 3, -46],
      ];
      pen.curve(flame, { width: 1.8, colour: SIGNAL_YELLOW });
    }
  }
  const pot = shape('18,-76 66,-76 63,-55 57,-51 27,-51 21,-55');
  pen.cover(pot);
  pen.paper(pot, blue, { shift: [1.6, 1.2], cut: 12 });
  pen.loop(pot, { width: 2.3 });
  pen.line(12, -72, 19, -72, { width: 3 });
  pen.line(65, -72, 72, -72, { width: 3 });
  if (isOn) {
    steam(pen, 30, -82, time, 1.1);
    steam(pen, 46, -84, time + 1, 1.1);
  } else {
    const lid = shape('16,-78 42,-86 68,-78');
    pen.curve(lid, { width: 2.3 });
    pen.dot(42, -88, 2.6);
  }
}

/** The small stove of the waiter. It has wheels and stands on his side of the wall. */
function drawTrolley(pen: Pen, time: number, isOn: boolean) {
  const { ink, grey, yellow } = pen.colours;
  pen.begin('trolley');
  for (const x of [6, 36]) {
    pen.line(x, -38, x, -9, { width: 2.2 });
    pen.circle(x, -4.4, 4, { width: 1.9, wobble: 0.3 });
  }
  pen.line(4, -15, 38, -15, { width: 2.2 });
  const top = rectangle(-2, -42, 44, -36);
  pen.coverPolygon(top, grey);
  pen.polygon(top, { width: 2.1 });
  if (isOn) {
    for (const [x, height] of shape('12,17 30,15 21,27')) {
      const sway = Math.sin(time * 15 + x) * 2.4;
      const flame: Point[] = [
        [x - 6, -49],
        [x - 5, -49 - height * 0.5],
        [x + sway, -49 - height],
        [x + 4.4, -49 - height * 0.42],
        [x + 6, -49],
      ];
      pen.cover(flame, yellow);
      pen.curve(flame, { width: 1.8 });
    }
  }
  const pan = shape('6,-50 35,-50 32,-43 9,-43');
  pen.cover(pan, ink);
  pen.line(35, -48.6, 52, -51, { width: 3.2 });
}

/** A dish under a cover. */
function drawDish(pen: Pen, x: number, y: number, scale: number) {
  pen.at(
    x,
    y,
    () => {
      const dome = shape('-17,-3 -14,-15 0,-22 14,-15 17,-3');
      const area: Point[] = [...dome, [0, -1]];
      pen.cover(area);
      pen.paper(area, pen.colours.yellow, { cut: 9, shift: [1.2, 0.8] });
      pen.curve(dome, { width: 2.1 });
      pen.dot(0, -24, 2.4);
      const plate = shape('-22,-1.6 0,0.4 22,-1.6');
      pen.curve(plate, { width: 2.8 });
      const reflection = ellipse(-6, -12, 2, 3.4);
      pen.cover(reflection);
    },
    { scale },
  );
}
