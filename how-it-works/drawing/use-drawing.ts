import { useEffect, useRef } from 'preact/hooks';
import type { Drawing } from './drawing';

/** Creates a drawing for a component as soon as its canvas is on the page. */
export function useDrawing<T extends Drawing>(create: (canvas: HTMLCanvasElement) => T) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<T>(null);
  useEffect(() => {
    drawing.current = create(canvas.current!);
  }, []);
  return [canvas, drawing] as const;
}
