/** The button that measures the steps of opening a ride on the computer of the reader. */

import { whole } from '../src/ui/format';
import { connect } from './engine/connection';
import { LARGE_RIDE } from './engine/rides';

export function prepareMeasurement() {
  const table = document.querySelector('#steps')!;
  const button = document.querySelector<HTMLButtonElement>('#measure')!;
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Measuring …';
    // A new engine, because code that has run before is faster.
    const engine = await connect();
    const steps = await engine.call('measureSteps', LARGE_RIDE);
    engine.close();

    const sum = Object.values(steps).reduce((a, b) => a + b, 0);
    for (const [step, milliseconds] of Object.entries({ ...steps, sum })) {
      table.querySelector(`[data-step=${step}]`)!.textContent = `${whole(milliseconds)} ms`;
    }
    table.classList.add('measured');
    button.hidden = true;
  });
}
