/** Somebody who walks between two places. The left one is 0 and the right one 1. */
export class Walker {
  isWalking = false;
  isFacingLeft = false;
  /** For the legs, in radians. */
  steps = 0;
  private goal: number;
  private onArrival = () => {};

  /** The speed is the part of the way that is covered in a second. */
  constructor(
    public place: number,
    public speed: number,
  ) {
    this.goal = place;
  }

  walkTo(goal: number): Promise<void> {
    this.goal = goal;
    this.isWalking = true;
    return new Promise(resolve => {
      this.onArrival = resolve;
    });
  }

  move(seconds: number) {
    if (!this.isWalking) return;
    const way = this.goal - this.place;
    const step = this.speed * seconds;
    if (way) this.isFacingLeft = way < 0;
    this.steps += step * 32;
    if (Math.abs(way) > step) {
      this.place += Math.sign(way) * step;
      return;
    }
    this.place = this.goal;
    this.isWalking = false;
    this.onArrival();
  }
}
