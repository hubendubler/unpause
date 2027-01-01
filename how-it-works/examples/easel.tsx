/** The cached chart. It is only painted if it has changed. The mark for the pointer lies over it. */

import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { invalidate } from '../../src/ui/render-loop';
import { useDrawing } from '../drawing/use-drawing';
import { CachedChart, EaselDrawing } from './easel-drawing';

export function Easel() {
  const version = useSignal(1);
  const painted = useSignal(0);
  const copied = useSignal(0);
  const [canvas, easel] = useDrawing(element => new EaselDrawing(element));
  const chartCanvas = useRef<HTMLCanvasElement>(null);
  const chart = useRef<CachedChart>(null);

  useEffect(() => {
    chart.current = new CachedChart(chartCanvas.current!);
    chart.current.onPaint = isChartPainted => {
      if (!isChartPainted) {
        copied.value++;
        return;
      }
      painted.value++;
      easel.current!.work();
    };
  }, []);

  const movePause = () => {
    const { pause } = chart.current!;
    chart.current!.pause = pause > 0.6 ? 0.08 : pause + 0.13;
    chart.current!.version = ++version.value;
    invalidate(chart.current!);
  };
  const setCache = (usesCache: boolean) => {
    chart.current!.usesCache = usesCache;
    invalidate(chart.current!);
  };

  return (
    <>
      <div class="easel">
        <canvas
          ref={canvas}
          class="drawing"
          role="img"
          aria-label="A painter next to a large picture on an easel. The painter sleeps while the picture does not change."
        />
        <canvas ref={chartCanvas} class="chart-on-easel" aria-hidden="true" />
      </div>
      <dl class="readout">
        <div>
          <dt>
            <code>version</code> of the chart
          </dt>
          <dd>{version.value}</dd>
        </div>
        <div>
          <dt>Chart painted</dt>
          <dd>{times(painted.value)}</dd>
        </div>
        <div>
          <dt>Copied from the cache</dt>
          <dd>{times(copied.value)}</dd>
        </div>
      </dl>
      <div class="actions">
        <button type="button" class="action main" onClick={movePause}>
          Move the pause
        </button>
        <label>
          <input
            type="checkbox"
            defaultChecked
            onChange={event => setCache(event.currentTarget.checked)}
          />{' '}
          Use the cache
        </label>
      </div>
    </>
  );
}

const times = (count: number) => (count === 1 ? 'once' : `${count} times`);
