/** A recorded pause with movement in it: what happened, and what the rider can do about it. */

import type { Movement } from '../../core/pauses';
import type { OpenRide } from '../../engine/engine';
import { choose, include } from '../edit';
import { reach, when, words } from '../format';
import { interrupt } from '../presentation';
import type { Group } from '../store';
import { showAround } from '../view';
import { Choice } from './controls';
import { PauseRow } from './pause-row';

const STATES: Record<'sure' | 'doubtful', [state: Group['state'], text: string][]> = {
  sure: [
    ['suggested', 'Repaired'],
    ['recorded', 'As recorded'],
  ],
  doubtful: [
    ['recorded', 'Leave it out'],
    ['counted', 'Count it as riding'],
  ],
};

export function GroupCard({ openRide, group }: { openRide: OpenRide; group: Group }) {
  const { recorded, current, sure, state } = group;
  const { t0 } = openRide;
  const title = sure ? 'Forgotten pause' : 'Movement during a pause';
  return (
    <section class="found">
      <h2>
        {title}, {when(openRide, recorded.start, false)}
      </h2>
      <p>{describe(group)}</p>
      {findDoubtful(group).map(movement => (
        <DoubtfulMovement
          key={movement.start}
          openRide={openRide}
          group={group}
          movement={movement}
        />
      ))}
      <Choice
        label="This pause"
        value={state}
        options={sure ? STATES.sure : STATES.doubtful}
        onChange={newState => {
          interrupt();
          choose(group, newState);
          showAround(recorded.start - t0, recorded.end - t0);
        }}
      />
      <ul class="rows">
        {current.map(pause => (
          <PauseRow key={pause.id} openRide={openRide} pause={pause} />
        ))}
      </ul>
      {!current.length && <p class="quiet">This pause is gone. The timer now runs through.</p>}
    </section>
  );
}

function describe({ recorded, suggested, movements, metres, sure }: Group): string {
  if (!sure) {
    const longest = movements.reduce((a, b) => (b.metres > a.metres ? b : a));
    return longest.doubt === 'walking'
      ? `The bike moved ${reach(longest.metres)} at walking pace.`
      : `The bike moved ${reach(longest.metres)} without pedalling. Was it on a ferry, in a train or in a car?`;
  }

  const end = recorded.open ? ' It never started again.' : '';
  const firstPause = suggested[0];
  const beganWithStop = firstPause?.start === recorded.start;
  if (!beganWithStop) return `You rode ${reach(metres)} during this pause.${end}`;

  const rides = movements.filter(movement => !movement.doubt);
  const rodeUntilEnd = rides.length === 1 && !recorded.open && rides[0].end >= recorded.end - 1;
  const timer = rodeUntilEnd ? 'before the timer started again.' : 'with the timer still off.';
  const stopLength = words(firstPause.end - firstPause.start);
  return `You stood for ${stopLength}, then rode ${reach(metres)} ${timer}${end}`;
}

/**
 * Finds movements that may not have been riding, next to others that certainly were, and that are
 * still paused.
 */
function findDoubtful({ sure, movements, current }: Group): Movement[] {
  if (!sure) return [];
  const isPaused = ({ start, end }: Movement) =>
    current.some(pause => start >= pause.start && end <= pause.end);
  return movements.filter(movement => movement.doubt && isPaused(movement));
}

interface DoubtfulMovementProps {
  openRide: OpenRide;
  group: Group;
  movement: Movement;
}

function DoubtfulMovement({ openRide, group, movement }: DoubtfulMovementProps) {
  const { start, end, metres, doubt } = movement;
  return (
    <p>
      The bike also moved {reach(metres)}{' '}
      {doubt === 'walking' ? 'at walking pace' : 'without pedalling'}.{' '}
      <button
        type="button"
        class="plain"
        onClick={() => {
          interrupt();
          include(group.source, movement);
          showAround(start - openRide.t0, end - openRide.t0);
        }}
      >
        Count it as riding
      </button>
    </p>
  );
}
