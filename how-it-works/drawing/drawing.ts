/**
 * Drawings on canvases. They are painted by the render loop of the app. A drawing starts to play
 * when it is scrolled into view for the first time. After that, it plays while it is visible.
 */

import { invalidate, type Painter } from '../../src/ui/render-loop';
import { currentPalette, onPaletteChange } from './palette';
import { Pen } from './pen';
import { isPaused, type Playable, setVisible, updatePlayback } from './playback';

/** The lines are drawn anew after this many seconds. */
const VARIANT_SECONDS = 0.3;
const VARIANTS = 3;
/**
 * A drawing has to be in view for this many milliseconds, so that it doesn't start while the reader
 * only scrolls past it.
 */
const MOMENT = 250;

const drawings = new Map<Element, Drawing>();

const observer = new IntersectionObserver(
  entries => {
    for (const { target, isIntersecting, intersectionRatio, intersectionRect } of entries) {
      const drawing = drawings.get(target)!;
      setVisible(drawing, isIntersecting);
      // On a small screen, a large drawing is never visible as a whole.
      const fillsScreen = intersectionRect.height > innerHeight * 0.6;
      drawing.isInView = intersectionRatio >= drawing.startShare || fillsScreen;
    }
  },
  { threshold: Array.from({ length: 11 }, (_, i) => i / 10) },
);

onPaletteChange(() => drawings.forEach(drawing => drawing.repaint()));

/** What the drawings have asked of the render loop, and what it has done. */
export const loopCount = { calls: 0, frames: 0, paintings: 0 };
let lastFrame = 0;

export abstract class Drawing implements Painter, Playable {
  protected readonly context: CanvasRenderingContext2D;
  /** Size in CSS pixels. */
  protected width = 0;
  protected height = 0;
  /** The drawing starts when this share of it is in view. */
  readonly startShare: number = 0.6;

  /** Whether the drawing changes by itself. */
  isMoving = true;
  isSmooth = false;
  /** Whether the reader has asked for the animation. Then it also plays while the others are paused. */
  isRequested = false;
  private hasStarted = false;
  private inView = false;
  private startTimer = 0;
  /** Seconds for which it has been playing. */
  private time = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
    drawings.set(canvas, this);
    new ResizeObserver(() => this.resize()).observe(canvas);
    // An observer should not change the size that it reports. So the first size is set before it runs.
    queueMicrotask(() => this.resize());
    observer.observe(canvas);
    isPaused.subscribe(() => this.startSoon());
    // If the reader presses a button of the example, the drawing doesn't have to wait any longer.
    canvas.closest('figure')?.addEventListener('click', ({ target }) => {
      if ((target as Element).closest('button')) this.start();
    });
  }

  // --- playing -----------------------------------------------------------------------------------

  get isPlaying(): boolean {
    return this.isMoving && (this.isRequested || (this.hasStarted && !isPaused.peek()));
  }

  setPlayback(changes: Partial<Pick<Drawing, 'isMoving' | 'isSmooth' | 'isRequested'>>) {
    Object.assign(this, changes);
    updatePlayback();
  }

  set isInView(isInView: boolean) {
    if (isInView === this.inView) return;
    this.inView = isInView;
    this.startSoon();
  }

  /** Starts after a moment, if the drawing is still in view then. */
  private startSoon() {
    clearTimeout(this.startTimer);
    if (!this.inView || this.hasStarted || isPaused.peek()) return;
    this.startTimer = window.setTimeout(() => {
      this.start();
      this.onFirstView();
    }, MOMENT);
  }

  private start() {
    clearTimeout(this.startTimer);
    this.hasStarted = true;
    updatePlayback();
  }

  /** Is called once, when the drawing starts because the reader has scrolled to it. */
  onFirstView() {}

  /** Is called before every picture while the drawing plays. */
  protected onTick(_seconds: number) {}

  advance(seconds: number) {
    this.time += seconds;
    this.onTick(seconds);
    this.repaint();
  }

  // --- painting ----------------------------------------------------------------------------------

  /** The height that a drawing of this width needs. */
  protected abstract heightFor(width: number): number;

  /** `time` are the seconds for which the drawing has been playing. */
  protected abstract draw(pen: Pen, time: number): void;

  private resize() {
    const { canvas } = this;
    const width = canvas.clientWidth;
    if (!width) return;
    const height = this.heightFor(width);
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    const ratio = Math.min(3, Math.max(1.5, devicePixelRatio));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = `${height}px`;
    this.render();
  }

  /** Paints the drawing with the next frame. */
  repaint() {
    loopCount.calls++;
    invalidate(this);
  }

  paint(now: number) {
    if (now !== lastFrame) loopCount.frames++;
    lastFrame = now;
    loopCount.paintings++;
    this.render();
  }

  private render() {
    const { canvas, context, width, height, time } = this;
    if (!width) return;
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.clearRect(0, 0, width, height);
    const pen = new Pen(context, currentPalette());
    const isStill = !this.isMoving || isPaused.peek();
    pen.variant = isStill ? 0 : Math.floor(time / VARIANT_SECONDS) % VARIANTS;
    this.draw(pen, time);
  }
}

/**
 * A small picture next to the text. It is always drawn in the size of the canvas in the HTML file
 * and then scaled.
 */
export class Spot extends Drawing {
  private readonly fullWidth = this.canvas.width;
  private readonly fullHeight = this.canvas.height;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly picture: (pen: Pen, time: number) => void,
  ) {
    super(canvas);
  }

  protected heightFor(width: number) {
    return Math.round((width * this.fullHeight) / this.fullWidth);
  }

  protected draw(pen: Pen, time: number) {
    const scale = this.width / this.fullWidth;
    pen.at(0, 0, () => this.picture(pen, time), { scale });
  }
}
