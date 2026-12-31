/** The lists of pauses and stops below the timeline. */

import type { OpenRide } from '../../engine/engine';
import { words } from '../format';
import { adding, lead, mainGroups, minorGroups, others, stops } from '../store';
import { onAddPause } from './band';
import { Fold, Icon } from './controls';
import { countOf } from './finding';
import { GroupCard } from './group-card';
import { PauseRow } from './pause-row';
import { Stops } from './stops';

/** The most important findings. They are at the top and always open. */
export function MainGroups({ openRide }: { openRide: OpenRide }) {
  if (!mainGroups.value.length) return null;
  return (
    <section class="lists main" aria-label="Forgotten pauses">
      <div class="founds">
        {mainGroups.value.map(group => (
          <GroupCard key={group.source} openRide={openRide} group={group} />
        ))}
      </div>
    </section>
  );
}

export function Lists({ openRide }: { openRide: OpenRide }) {
  return (
    <section class="lists rest" aria-label="Pauses">
      {stops.value.length > 0 && <Stops openRide={openRide} />}
      {minorGroups.value.length > 0 && <MinorGroups openRide={openRide} />}
      {others.value.length > 0 && <OtherPauses openRide={openRide} />}
      <p class="act">
        <button
          type="button"
          class={adding.value ? 'soft strong' : 'soft'}
          aria-pressed={adding.value}
          onClick={event => onAddPause(openRide, event)}
        >
          <Icon name="plus" />
          Add a pause
        </button>
        {adding.value && <span class="next">Now drag over the timeline.</span>}
      </p>
    </section>
  );
}

function MinorGroups({ openRide }: { openRide: OpenRide }) {
  const groups = minorGroups.value;
  const more = mainGroups.value.length ? 'more ' : '';
  const title = countOf(
    groups.length,
    `One ${more}pause with movement in it`,
    `${more}pauses with movement in them`,
  );
  return (
    <Fold title={title}>
      <div class="founds">
        {groups.map(group => (
          <GroupCard key={group.source} openRide={openRide} group={group} />
        ))}
      </div>
    </Fold>
  );
}

function OtherPauses({ openRide }: { openRide: OpenRide }) {
  const list = others.value;
  const hasGroups = mainGroups.value.length > 0 || minorGroups.value.length > 0;
  const other = hasGroups ? 'other ' : '';
  const isShortAndImportant = lead.value === 'none' && !mainGroups.value.length && list.length < 8;
  const duration = list.reduce((sum, { start, end }) => sum + end - start, 0);
  const title = (
    <>
      {countOf(list.length, `One ${other}pause`, `${other}pauses`)}{' '}
      <span class="long">{words(duration)}</span>
    </>
  );
  return (
    <Fold open={isShortAndImportant} title={title}>
      <ul class="rows">
        {list.map(pause => (
          <PauseRow key={pause.id} openRide={openRide} pause={pause} />
        ))}
      </ul>
    </Fold>
  );
}
