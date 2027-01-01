import { clamp, mix } from '../../src/ui/motion';
import { Drawing } from '../drawing/drawing';
import { SIGNAL_YELLOW } from '../drawing/palette';
import type { Pen } from '../drawing/pen';
import { move, type Point, rectangle, shape } from '../drawing/shapes';
import { cafe, restingCyclist } from '../figures/cafe';
import { cyclist, WHEEL_RADIUS } from '../figures/cyclist';
import { person } from '../figures/person';
import { shadow } from '../figures/scenery';

/** Two roads to the same finish, one for a cyclist and one for a walker. */
export class RaceDrawing extends Drawing {
  /** It should be visible as a whole when the race begins. */
  override readonly startShare = 0.9;
  /** How far the cyclist and the walker have come, from 0 to 1. */
  cyclistShare = 0;
  walkerShare = 0;
  /** How many samples the walker has added up so far. */
  samples = 0;
  /** Is called with every frame during the race. */
  onFrame: ((seconds: number) => void) | null = null;

  protected override onTick(seconds: number) {
    this.onFrame?.(seconds);
  }

  private get isNarrow() {
    return this.width < 560;
  }

  protected heightFor(width: number) {
    return width < 560 ? 218 : 262;
  }

  private get roadHeight() {
    return this.isNarrow ? 9 : 11;
  }

  private get scale() {
    return this.isNarrow ? 0.48 : 0.6;
  }

  private toX(share: number) {
    const { width, isNarrow } = this;
    return isNarrow ? mix(36, width - 64, share) : mix(58, width - 102, share);
  }

  protected draw(pen: Pen, time: number) {
    const { height, isNarrow, scale } = this;
    const lower = height - this.roadHeight - 8;
    const upper = lower - (isNarrow ? 104 : 128);
    this.drawFinish(pen, upper, lower);
    this.drawRoad(pen, upper, this.cyclistShare);
    this.drawStones(pen, upper);
    this.drawRoad(pen, lower, this.walkerShare);
    this.drawSamples(pen, lower);

    const size = isNarrow ? 7.6 : 9.6;
    const lettering = { size, width: size * 0.21 };
    pen.begin('names');
    pen.write('prefix sums', this.toX(0) + 92 * scale, upper - 40 * scale, lettering);
    pen.write('adding up', this.toX(0) + 66 * scale, lower - 40 * scale, lettering);
    this.drawCyclist(pen, upper, time);
    this.drawWalker(pen, lower, time);
    if (this.samples) this.drawCount(pen, lower);
  }

  private drawCyclist(pen: Pen, ground: number, time: number) {
    const { cyclistShare: share, scale, isNarrow } = this;
    pen.begin('cyclist');
    if (share === 1) {
      // He has time for a coffee.
      const drinkCoffee = () => {
        cafe(pen, time);
        pen.at(-36, 0, () => restingCyclist(pen, time));
      };
      const x = this.toX(1) + (isNarrow ? 42 : 66);
      pen.at(x, ground, drinkCoffee, { scale: scale * 0.9 });
      return;
    }
    const wheels = (this.toX(share) - this.toX(0)) / (WHEEL_RADIUS * scale);
    const riding = {
      pedals: wheels * 0.5,
      wheels,
      time,
      wind: share ? 1 : 0.2,
      mood: 'happy',
    } as const;
    pen.at(this.toX(share) - 40 * scale, ground, () => cyclist(pen, riding), { scale });
  }

  private drawWalker(pen: Pen, ground: number, time: number) {
    const { walkerShare: share } = this;
    const isWalking = share > 0 && share < 1;
    pen.begin('walker');
    pen.at(
      this.toX(share),
      ground,
      () => {
        shadow(pen, 0, 2, 32);
        const look = { hat: 'cap', hasMoustache: true } as const;
        if (isWalking) {
          const rightHand: Point = [12 + Math.sin(time * 12) * 5, 10];
          person(pen, { ...look, walk: time * 12, rightHand, lean: 0.07 });
        } else {
          person(pen, { ...look, mood: share === 1 ? 'asleep' : 'awake' });
        }
        if (isWalking && share > 0.4) drawSweat(pen, time);
      },
      { scale: this.scale * 1.55 },
    );
  }

  /** What the walker has added up so far. */
  private drawCount(pen: Pen, ground: number) {
    const { width, isNarrow, samples, scale } = this;
    const text = `${Math.floor(samples / 1e6)} million samples`;
    const size = isNarrow ? 7.2 : 8.6;
    const half = pen.measure(text, size) / 2 + 4;
    const x = clamp(this.toX(this.walkerShare), half, width - half);
    pen.begin('count');
    pen.write(text, x, ground - 130 * scale, { size, align: 'center', width: size * 0.2 });
  }

  /** The part that is done is yellow. */
  private drawRoad(pen: Pen, top: number, share: number) {
    const { width } = this;
    const bottom = top + this.roadHeight;
    pen.begin('road');
    if (share > 0) {
      pen.coverPolygon(rectangle(this.toX(0), top, this.toX(share), bottom), SIGNAL_YELLOW);
    }
    pen.line(2, top, width - 2, top, { width: 2 });
    pen.line(2, bottom, width - 2, bottom, { width: 2 });
  }

  /** One mark for every sample, as far as there is space for them. */
  private drawSamples(pen: Pen, top: number) {
    const { context, colours } = pen;
    context.beginPath();
    for (let x = this.toX(0); x <= this.toX(1); x += 4) {
      context.moveTo(x, top + 1);
      context.lineTo(x - 0.6, top + this.roadHeight - 1);
    }
    context.lineWidth = 1.1;
    context.strokeStyle = colours.ink;
    context.stroke();
  }

  private drawStones(pen: Pen, ground: number) {
    const count = this.isNarrow ? 4 : 8;
    const stone = shape('-6,0 -6,-9 -3,-14 3,-14 6,-9 6,0');
    for (let i = 1; i < count; i++) {
      pen.begin(`stone ${i}`);
      const drawStone = () => {
        pen.cover(stone);
        pen.curve([stone[0], ...stone, stone[5]], { width: 1.8 });
      };
      pen.at(this.toX(i / count), ground, drawStone, { scale: this.isNarrow ? 0.8 : 1 });
    }
  }

  private drawFinish(pen: Pen, upper: number, lower: number) {
    const size = this.isNarrow ? 6 : 7;
    const pole = this.toX(1) + 6;
    const top = upper - (this.isNarrow ? 78 : 102);
    pen.begin('finish');
    pen.line(pole, lower, pole, top, { width: 2.6 });
    const square = rectangle(0, 0, size, size);
    for (let row = 0; row < 3; row++) {
      for (let column = row % 2; column < 5; column += 2) {
        const place: Point = [pole + 1 + column * size, top + row * size];
        pen.coverPolygon(move(square, place), pen.colours.ink);
      }
    }
    pen.polygon(rectangle(pole + 1, top, pole + 1 + 5 * size, top + 3 * size), { width: 1.8 });
  }
}

function drawSweat(pen: Pen, time: number) {
  for (const delay of [0, 0.5]) {
    const age = (time * 1.6 + delay) % 1;
    const x = -16 - age * 9;
    const y = -68 - Math.sin(age * Math.PI) * 7;
    pen.line(x, y, x - 2, y - 3, { width: 2.2 });
  }
}
