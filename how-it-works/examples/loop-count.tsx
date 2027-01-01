/** What the render loop does for the drawings on this page. */

import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { loopCount, Spot } from '../drawing/drawing';
import type { Pen } from '../drawing/pen';
import { isPaused } from '../drawing/playback';
import { useDrawing } from '../drawing/use-drawing';
import { cyclist } from '../figures/cyclist';
import { PauseButton } from './pause-button';

export function LoopCount() {
  const lastSecond = useSignal({ calls: 0, frames: 0, paintings: 0 });
  const [canvas] = useDrawing(element => new Spot(element, drawRollers));
  useEffect(() => {
    let last = { ...loopCount };
    const timer = setInterval(() => {
      const { calls, frames, paintings } = loopCount;
      lastSecond.value = {
        calls: calls - last.calls,
        frames: frames - last.frames,
        paintings: paintings - last.paintings,
      };
      last = { calls, frames, paintings };
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const { calls, frames, paintings } = lastSecond.value;
  return (
    <div class="live">
      <canvas
        ref={canvas}
        width={162}
        height={182}
        class="rollers"
        role="img"
        aria-label="A cyclist rides on rollers."
      />
      <p>
        In the last second, the drawings called <code>invalidate</code> <b>{calls}</b> times. That
        led to <b>{frames}</b> frames and <b>{paintings}</b> paintings.
      </p>
      <PauseButton />
    </div>
  );
}

function drawRollers(pen: Pen, time: number) {
  const areStill = isPaused.peek();
  pen.at(32, 164, () => {
    pen.begin('rollers');
    pen.line(-28, 13, 124, 13, { width: 2.6 });
    const [cos, sin] = [Math.cos(time * -40), Math.sin(time * -40)];
    for (const x of [-12, 12, 92]) {
      pen.circle(x, 5, 5.6, { width: 2 });
      pen.line(x, 5, x + 4 * cos, 5 + 4 * sin, { width: 1.4 });
    }
    pen.begin('rider');
    cyclist(pen, {
      pedals: time * 6,
      wheels: time * 9,
      time,
      wind: areStill ? 0 : 0.5,
      mood: areStill ? 'asleep' : 'happy',
    });
  });
}
