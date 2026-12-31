/**
 * The handles at both ends of the selected pause, with their times, and the button that removes the
 * pause.
 */

import { h, render } from 'preact';
import type { OpenRide } from '../../engine/engine';
import { nudge, remove } from '../edit';
import { clock } from '../format';
import { clamp } from '../motion';
import { Icon } from '../page/controls';
import type { Edge } from '../pause-drag';
import { type ShownPause, shownPauses } from '../stage';
import { adding, dragging, pauses, type Range, selected } from '../store';
import type { Scale } from './scale';

const EDGES = ['start', 'end'] as const;

/** Seconds that a key moves an end by. */
const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
  PageDown: -60,
  PageUp: 60,
};

interface Handle {
  element: HTMLElement;
  label: HTMLElement;
}

export class Handles {
  /** Where the times are, in pixels. */
  labels: Range[] = [];
  readonly removeButton = document.createElement('button');
  private readonly handles: Record<Edge, Handle>;
  /** All times are equally wide. Zero until the width has been measured. */
  private labelWidth = 0;

  constructor(
    private readonly host: HTMLElement,
    private readonly scale: Scale,
  ) {
    this.handles = {
      start: this.createHandle('start', 'Pause begins'),
      end: this.createHandle('end', 'Pause ends'),
    };
    this.createRemoveButton();
  }

  focus(edge: Edge) {
    this.handles[edge].element.focus({ preventScroll: true });
  }

  /** Has to be called when the font has changed. */
  resetLabelWidth() {
    this.labelWidth = 0;
  }

  /** Moves the handles to the ends of the selected pause. Hides the ones that cannot be used. */
  update(openRide: OpenRide) {
    const { scale } = this;
    const pause = this.findPause();
    const x = {
      start: pause ? scale.toX(pause.from) : 0,
      end: pause ? scale.toX(pause.to) : 0,
    };
    const isWideEnough = x.end - x.start >= 10;
    const visible = EDGES.filter(edge => {
      const isInView = x[edge] >= -2 && x[edge] <= scale.width + 2;
      const isEndOfRide = edge === 'end' && pause?.open;
      return isWideEnough && isInView && !isEndOfRide;
    });
    const showsButton = isWideEnough && x.end > 0 && x.start < scale.width && !dragging.peek();

    for (const edge of EDGES) setHidden(this.handles[edge].element, !visible.includes(edge));
    setHidden(this.removeButton, !showsButton);
    this.labels = [];
    if (!pause || (!visible.length && !showsButton)) return;

    for (const edge of visible) {
      moveTo(this.handles[edge].element, x[edge]);
      this.updateTime(edge, pause, openRide);
    }
    this.placeLabels(x, visible);
  }

  private findPause(): ShownPause | undefined {
    const isAboutToDraw = adding.peek() && !dragging.peek();
    if (isAboutToDraw) return undefined;
    return shownPauses.find(pause => pause.id === selected.peek());
  }

  private updateTime(edge: Edge, pause: ShownPause, openRide: OpenRide) {
    const { element, label } = this.handles[edge];
    const second = edge === 'start' ? pause.from : pause.to;
    const time = clock(openRide, openRide.t0 + second);
    if (label.textContent === time) return;
    label.textContent = time;
    element.setAttribute('aria-valuetext', time);
    element.setAttribute('aria-valuenow', String(Math.round(second)));
    element.setAttribute('aria-valuemin', '0');
    element.setAttribute('aria-valuemax', String(openRide.length));
  }

  /**
   * The times are outside of the pause if there is space, but always in view and next to each
   * other.
   */
  private placeLabels(x: Record<Edge, number>, visible: Edge[]) {
    if (visible.length) this.labelWidth ||= this.handles[visible[0]].label.offsetWidth;
    const width = this.labelWidth || 66;
    const last = this.scale.width - width - 4;
    let start = clamp(x.start - width + 1, 4, last);
    let end = clamp(x.end - 1, 4, last);
    if (visible.length === 2 && end < start + width + 4) {
      end = Math.min(last, start + width + 4);
      start = Math.min(start, end - width - 4);
    }
    moveTo(this.handles.start.label, start - x.start);
    moveTo(this.handles.end.label, end - x.end);
    moveTo(this.removeButton, end + width / 2);
    this.labels = visible.map(edge => {
      const from = edge === 'start' ? start : end;
      return { from, to: from + width };
    });
  }

  private createHandle(edge: Edge, description: string): Handle {
    const element = document.createElement('div');
    const grip = document.createElement('i');
    const label = document.createElement('b');
    element.className = `edge ${edge}`;
    element.dataset.edge = edge;
    element.tabIndex = 0;
    element.setAttribute('role', 'slider');
    element.setAttribute('aria-label', description);
    element.hidden = true;
    element.append(grip, label);
    element.addEventListener('keydown', event => this.onKeyDown(event, edge));
    this.host.append(element);
    return { element, label };
  }

  private createRemoveButton() {
    const button = this.removeButton;
    button.type = 'button';
    button.className = 'bin';
    button.title = 'Remove this pause';
    button.setAttribute('aria-label', 'Remove this pause');
    button.hidden = true;
    button.addEventListener('click', () => this.removeSelected());
    render(h(Icon, { name: 'bin' }), button);
    this.host.append(button);
  }

  private removeSelected() {
    if (selected.value) remove(selected.value);
    this.host.focus({ preventScroll: true });
  }

  private onKeyDown(event: KeyboardEvent, edge: Edge) {
    const pause = pauses.value.find(({ id }) => id === selected.value);
    if (!pause) return;
    const step = KEY_STEPS[event.key];
    if (step) nudge(pause.id, edge, pause[edge] + step * (event.shiftKey ? 10 : 1));
    else if (event.key === 'Delete' || event.key === 'Backspace') this.removeSelected();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
}

/** Only changes the element if necessary, because this is called with every frame. */
function setHidden(element: HTMLElement, hidden: boolean) {
  if (element.hidden !== hidden) element.hidden = hidden;
}

function moveTo(element: HTMLElement, x: number) {
  element.style.transform = `translate3d(${x}px,0,0)`;
}
