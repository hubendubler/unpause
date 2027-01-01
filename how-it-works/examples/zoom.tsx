/** The speed curve at different zooms, with the points that are drawn. */

import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { OpenRide } from '../../src/engine/engine';
import { whole } from '../../src/ui/format';
import { useDrawing } from '../drawing/use-drawing';
import { ZoomDrawing } from './zoom-drawing';

/** The view shows at least this many seconds. */
const SHORTEST = 90;

export function Zoom({ openRide }: { openRide: OpenRide }) {
  /** 0 is the shortest part, and 1 the whole ride. */
  const zoom = useSignal(0.36);
  const info = useSignal({ level: 0, points: 0, secondsPerPixel: 0 });
  const [canvas, drawing] = useDrawing(element => new ZoomDrawing(element, openRide));
  const span = SHORTEST * (openRide.length / SHORTEST) ** zoom.value;

  useEffect(() => {
    const scene = drawing.current!;
    scene.span = span;
    scene.balloonHeight = zoom.value;
    scene.repaint();
    const { level } = scene;
    info.value = {
      level,
      points: Math.ceil(span / 2 ** level),
      secondsPerPixel: span / scene.canvas.clientWidth,
    };
  }, [span]);

  const { level, points, secondsPerPixel } = info.value;
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="The speed curve with its points. A hot-air balloon with two passengers rises above it when you zoom out."
      />
      <label class="slider">
        <span>Zoom</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.005}
          value={zoom.value}
          aria-valuetext={formatSpan(span)}
          onInput={event => {
            zoom.value = Number(event.currentTarget.value);
          }}
        />
      </label>
      <dl class="readout">
        <div>
          <dt>Visible</dt>
          <dd>{formatSpan(span)}</dd>
        </div>
        <div>
          <dt>One pixel stands for</dt>
          <dd>{secondsPerPixel.toFixed(secondsPerPixel < 1 ? 2 : 1)} s</dd>
        </div>
        <div>
          <dt>Level</dt>
          <dd>
            {level}, one point for {level === 0 ? 'every second' : `${2 ** level} seconds`}
          </dd>
        </div>
        <div>
          <dt>Points drawn</dt>
          <dd>
            {points} instead of {whole(span)}
          </dd>
        </div>
      </dl>
    </>
  );
}

function formatSpan(seconds: number): string {
  return seconds < 120 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;
}
