import { pickFile } from './app';
import { Icon } from './controls';
import { openSample } from './opening';
import { ProblemNote } from './problem';
import { opening } from './store';

export function Start() {
  const name = opening.value;
  return (
    <main class={`welcome${name ? ' busy' : ''}`}>
      <div class="pitch">
        <h1>Forgot to press resume?</h1>
        <p>
          Your Wahoo kept recording while it was paused. Open the ride here and get the missing
          kilometres back.
        </p>
        <div class="choices">
          <button type="button" class="go" onClick={pickFile}>
            <Icon name="open" />
            Open a ride
          </button>
          <button type="button" class="soft" onClick={() => void openSample()}>
            Try a made-up ride
          </button>
        </div>
        <p class="hint">You can also drop a .fit file anywhere on this page.</p>
      </div>
      <div class="post" aria-hidden="true">
        <div class="sign">
          <span class="from">
            <span class="struck">Pause</span>
          </span>
        </div>
      </div>
      <div class="road" aria-hidden="true" />
      <div class="below">
        <ProblemNote />
        <p class="promise" role="status">
          {name && name !== 'sample'
            ? `Reading ${name}`
            : 'Your file stays on this device. Nothing is uploaded.'}
        </p>
        <details>
          <summary>Where do I find the file?</summary>
          <p>
            In the Wahoo app, open History and pick the ride. Tap the three dots, then Share
            activity and Download .fit activity.
          </p>
          <p>Or connect the ELEMNT to a computer by USB and look in its exports folder.</p>
        </details>
        <p class="fine">
          Works with rides from Wahoo ELEMNT devices. Unpause is not affiliated with Wahoo Fitness.
        </p>
      </div>
    </main>
  );
}
