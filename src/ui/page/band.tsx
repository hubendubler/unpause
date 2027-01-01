/** The dark band with the timeline, the overview and their buttons. */

import { type ComponentChildren, createRef } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { OpenRide } from '../../engine/engine';
import { addInView } from '../add-in-view';
import { canRedo, canUndo, redo, undo } from '../edit';
import { interrupt } from '../presentation';
import { adding } from '../store';
import { Overview } from '../timeline/overview';
import { Timeline } from '../timeline/timeline';
import { showAll, view, zoom, zoomed } from '../view';
import { Icon } from './controls';
import { showPause } from './pause-row';

const band = createRef<HTMLElement>();

interface Props {
  openRide: OpenRide;
  label?: string;
}

export function Band({ openRide, label = 'Timeline' }: Props) {
  const chart = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timeline = new Timeline(chart.current!);
    const overview = new Overview(strip.current!);
    return () => {
      timeline.destroy();
      overview.destroy();
    };
  }, []);
  return (
    <section class="band" aria-label={label} ref={band}>
      <div class="tools">
        <Tool label="Undo" disabled={!canUndo.value} onClick={undo}>
          <Icon name="undo" />
        </Tool>
        <Tool label="Redo" disabled={!canRedo.value} onClick={redo}>
          <Icon name="redo" />
        </Tool>
        <button
          type="button"
          class="tool new"
          aria-pressed={adding.value}
          title="Press, then drag over the timeline. Or just hold Shift and drag."
          aria-label="Add a pause"
          onClick={event => onAddPause(openRide, event)}
        >
          <Icon name="plus" />
          <span class="full">Add a pause</span>
          <span class="brief">Pause</span>
        </button>
        <span class="gap" />
        <button
          type="button"
          class="tool text"
          disabled={!zoomed.value}
          onClick={() => {
            interrupt();
            showAll();
          }}
        >
          Whole ride
        </button>
        <Tool label="Zoom out" disabled={!zoomed.value} onClick={() => zoomBy(2)}>
          <Icon name="minus" />
        </Tool>
        <Tool label="Zoom in" onClick={() => zoomBy(0.5)}>
          <Icon name="plus" />
        </Tool>
      </div>
      <div
        class="chart"
        ref={chart}
        tabIndex={0}
        role="group"
        aria-label="Speed over time. Arrow keys move, plus and minus zoom, Delete removes the chosen pause."
      />
      <div class="strip" ref={strip} aria-hidden="true" />
    </section>
  );
}

function zoomBy(factor: number) {
  interrupt();
  zoom(factor);
}

/**
 * After this button was clicked, dragging over the timeline adds a pause. That is not possible with
 * the keyboard.
 */
export function onAddPause(openRide: OpenRide, event: MouseEvent) {
  interrupt();
  const isFromKeyboard = event.detail === 0;
  if (isFromKeyboard) {
    showPause(openRide, addInView((view.from + view.to) / 2));
    return;
  }
  adding.value = !adding.value;
  if (adding.value) {
    band.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

interface ToolProps {
  label: string;
  disabled?: boolean;
  onClick(): void;
  children: ComponentChildren;
}

/** A button with an icon. */
function Tool({ label, disabled, onClick, children }: ToolProps) {
  return (
    <button
      type="button"
      class="tool"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
