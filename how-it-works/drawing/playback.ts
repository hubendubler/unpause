/** Moves the drawings that are visible. */

import { signal } from '@preact/signals';
import { prefersReducedMotion } from '../../src/ui/motion';
import { animate } from '../../src/ui/render-loop';

export interface Playable {
  /** Whether it moves at the moment, provided that it is visible. */
  readonly isPlaying: boolean;
  /** Whether it moves with every frame, and not only ten times per second. */
  readonly isSmooth: boolean;
  advance(seconds: number): void;
  repaint(): void;
}

/** Milliseconds between two pictures of a drawing that is not smooth. */
const TICK = 100;

/** The reader can pause all drawings. */
export const isPaused = signal(prefersReducedMotion());

const visible = new Set<Playable>();
let timer = 0;
let lastTick = 0;
let isAnimating = false;

export function setVisible(drawing: Playable, isVisible: boolean) {
  if (isVisible) visible.add(drawing);
  else visible.delete(drawing);
  updatePlayback();
}

/** Starts or stops the timer and the animation. Has to be called when a drawing has changed. */
export function updatePlayback() {
  const needsTimer = hasPlaying({ isSmooth: false });
  if (needsTimer && !timer) {
    lastTick = performance.now();
    timer = window.setInterval(tick, TICK);
  }
  if (!needsTimer && timer) {
    clearInterval(timer);
    timer = 0;
  }
  if (!isAnimating && hasPlaying({ isSmooth: true })) startAnimation();
}

document.addEventListener('visibilitychange', updatePlayback);
isPaused.subscribe(() => {
  updatePlayback();
  for (const drawing of visible) drawing.repaint();
});

function findPlaying({ isSmooth }: { isSmooth: boolean }): Playable[] {
  if (document.hidden) return [];
  return [...visible].filter(drawing => drawing.isPlaying && drawing.isSmooth === isSmooth);
}

function hasPlaying(kind: { isSmooth: boolean }): boolean {
  return findPlaying(kind).length > 0;
}

function tick() {
  const now = performance.now();
  const seconds = Math.min(0.2, (now - lastTick) / 1000);
  lastTick = now;
  for (const drawing of findPlaying({ isSmooth: false })) drawing.advance(seconds);
}

function startAnimation() {
  isAnimating = true;
  let lastFrame: number | null = null;
  animate(now => {
    const seconds = lastFrame === null ? 0 : Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (seconds) for (const drawing of findPlaying({ isSmooth: true })) drawing.advance(seconds);
    isAnimating = hasPlaying({ isSmooth: true });
    return isAnimating;
  });
}
