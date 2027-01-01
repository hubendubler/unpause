/** Three gestures that change a pause, and the steps that they share. */

import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { canUndo, undo } from '../../src/ui/edit';
import { clock } from '../../src/ui/format';
import { ride } from '../../src/ui/store';
import type { Drawing } from '../drawing/drawing';
import { useDrawing } from '../drawing/use-drawing';
import { EndPanel, MapPanel, moveWithKeys, NewPausePanel, type Trace } from './gestures-drawing';

interface Gesture {
  title: string;
  /** For a narrow screen. */
  shortTitle: string;
  /** The two steps that depend on the gesture. */
  findTime: string;
  changePauses: string;
  description: string;
  hasGrip: boolean;
  createDrawing(
    canvas: HTMLCanvasElement,
    onMove: (trace: Trace) => void,
    grip: HTMLElement | null,
  ): Drawing;
}

const GESTURES: Gesture[] = [
  {
    title: 'Move the end on the timeline',
    shortTitle: 'Timeline',
    findTime: 'Look up the time at this position of the timeline',
    changePauses: 'Move the end of the pause to this time',
    description: 'A part of the timeline with a pause. A figure stands at each end of it.',
    hasGrip: true,
    createDrawing: (canvas, onMove, grip) => new EndPanel(canvas, onMove, grip),
  },
  {
    title: 'Move the end on the map',
    shortTitle: 'Map',
    findTime: 'Find the closest point of the route, and when the rider was there',
    changePauses: 'Move the end of the pause to this time',
    description: 'A part of the map with the route. A figure stands at each end of the pause.',
    hasGrip: true,
    createDrawing: (canvas, onMove, grip) => new MapPanel(canvas, onMove, grip),
  },
  {
    title: 'Draw a new pause',
    shortTitle: 'New pause',
    findTime: 'Look up the time at this position of the timeline',
    changePauses: 'Add a pause from the start of the drag to this time',
    description: 'A part of the timeline without a pause. Drag over it to draw one.',
    hasGrip: false,
    createDrawing: (canvas, onMove) => new NewPausePanel(canvas, onMove),
  },
];

export function Gestures() {
  /** The gesture whose steps are shown. On a narrow screen, it is also the only one with a drawing. */
  const chosen = useSignal(0);
  const traces = useSignal<(Trace | null)[]>(GESTURES.map(() => null));
  return (
    <div class="gestures">
      <div class="tabs" role="group" aria-label="Gesture">
        {GESTURES.map(({ shortTitle }, i) => (
          <button
            key={shortTitle}
            type="button"
            class="action"
            aria-pressed={chosen.value === i}
            onClick={() => (chosen.value = i)}
          >
            {shortTitle}
          </button>
        ))}
      </div>
      {GESTURES.map((gesture, i) => (
        <GesturePanel
          key={gesture.title}
          gesture={gesture}
          isChosen={chosen.value === i}
          onChoose={() => (chosen.value = i)}
          onMove={trace => (traces.value = traces.value.with(i, trace))}
        />
      ))}
      <Steps gesture={GESTURES[chosen.value]} trace={traces.value[chosen.value]} />
      <div class="actions">
        <button type="button" class="action" disabled={!canUndo.value} onClick={undo}>
          Undo
        </button>
      </div>
    </div>
  );
}

interface PanelProps {
  gesture: Gesture;
  isChosen: boolean;
  onChoose(): void;
  onMove(trace: Trace): void;
}

function GesturePanel({ gesture, isChosen, onChoose, onMove }: PanelProps) {
  const grip = useRef<HTMLButtonElement>(null);
  const [canvas] = useDrawing(element => gesture.createDrawing(element, onMove, grip.current));
  return (
    <div
      class={`gesture ${isChosen ? 'chosen' : ''}`}
      onPointerDownCapture={onChoose}
      onFocusCapture={onChoose}
      onPointerEnter={({ pointerType, buttons }) => {
        if (pointerType === 'mouse' && !buttons) onChoose();
      }}
    >
      <p>
        <b>{gesture.title}</b>
      </p>
      <div class="panel">
        <canvas
          ref={canvas}
          class={`drawing ${gesture.hasGrip ? '' : 'draws'}`}
          role="img"
          aria-label={gesture.description}
        />
        {gesture.hasGrip && (
          <button
            ref={grip}
            type="button"
            class="grip"
            aria-label="End of the pause. Move it with the arrow keys."
            onKeyDown={moveWithKeys}
          />
        )}
      </div>
    </div>
  );
}

/** What happens during a drag. Next to every step, there is what it has done last. */
function Steps({ gesture, trace }: { gesture: Gesture; trace: Trace | null }) {
  const time = (seconds: number) => (ride.value ? clock(ride.value, seconds) : '');
  const hasSnapped = trace !== null && Math.abs(trace.used - trace.pointer) > 1;
  const pause = trace?.pause;
  const change = gesture.hasGrip
    ? pause && `end at ${time(pause.end)}`
    : pause && `${time(pause.start)} to ${time(pause.end)}`;
  const isCancelled = trace?.state === 'cancelled';
  const historyStates = { dragging: 'not yet', kept: 'done', cancelled: 'cancelled' };
  return (
    <ol class="steps">
      <Step result={trace && `${trace.countBefore} pauses`}>Remember the list of pauses</Step>
      <Step result={trace && time(trace.pointer)}>
        <mark>{gesture.findTime}</mark>
      </Step>
      <Step result={trace && (hasSnapped ? time(trace.used) : 'nothing close')}>
        Snap to a stop or start if one is close
      </Step>
      <Step result={change}>
        <mark>{gesture.changePauses}</mark>
      </Step>
      <Step result={trace && (isCancelled ? 'the old list again' : `${trace.count} pauses`)}>
        Show the new list on the timeline and the map
      </Step>
      <Step result={trace && historyStates[trace.state]}>
        Add one step to the history when the pointer is released
      </Step>
    </ol>
  );
}

function Step({ result, children }: { result?: string | null; children: ComponentChildren }) {
  return (
    <li>
      <div>
        <span>{children}</span> <output>{result || '\u00a0'}</output>
      </div>
    </li>
  );
}
