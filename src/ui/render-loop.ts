/** The animation loop of the page. It only runs while something moves or has to be repainted. */

export interface Painter {
  paint(now: number): void;
}

/** Is called with every frame until it returns false. */
type Animation = (now: number) => boolean;

const animations = new Set<Animation>();
const outdated = new Set<Painter>();
let requestedFrame = 0;

/**
 * Repaints with the next frame. However often this is called before that, each painter paints only
 * once.
 */
export function invalidate(painter: Painter) {
  outdated.add(painter);
  requestFrame();
}

/** Starts an animation. The returned function stops it. */
export function animate(animation: Animation): () => void {
  animations.add(animation);
  requestFrame();
  return () => animations.delete(animation);
}

function requestFrame() {
  if (!requestedFrame) requestedFrame = requestAnimationFrame(renderFrame);
}

function renderFrame(now: number) {
  requestedFrame = 0;
  for (const animation of [...animations]) {
    const continues = animation(now);
    if (!continues) animations.delete(animation);
  }

  const painters = [...outdated];
  outdated.clear();
  for (const painter of painters) painter.paint(now);

  if (animations.size || outdated.size) requestFrame();
}
