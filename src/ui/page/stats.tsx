/** The totals of the ride, and how much they have changed. */

import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Totals } from '../../core/ride';
import type { OpenRide } from '../../engine/engine';
import {
  climb,
  climbUnit,
  distance,
  distanceUnit,
  hms,
  inUnits,
  miles,
  setMiles,
  short,
  speed,
  speedUnit,
  whole,
} from '../format';
import { shownTotals } from '../stage';
import { Choice } from './controls';

const averageSpeed = ({ distance, timer }: Totals) => (timer ? distance / timer : 0);

/** Returns null if the difference is too small to be visible. */
function formatChange(
  difference: number,
  format: (value: number) => string,
  minimum: number,
): string | null {
  if (Math.abs(difference) < minimum) return null;
  const sign = difference > 0 ? '+' : '\u2212';
  return sign + format(Math.abs(difference));
}

export function Stats({ openRide }: { openRide: OpenRide }) {
  const box = useHiddenExtraStats(openRide);
  const recorded = openRide.stored;
  const totals = shownTotals.value ?? recorded;
  const change = (key: keyof Totals) => totals[key] - recorded[key];
  const distanceDigits = inUnits(totals.distance) >= 100 ? 1 : 2;
  const minDistance = (miles.value ? 1609 : 1000) / 200;
  return (
    <div class="stats" ref={box}>
      <dl>
        <Stat
          name="Distance"
          value={distance(totals.distance, distanceDigits)}
          unit={distanceUnit()}
          change={formatChange(change('distance'), distance, minDistance)}
        />
        <Stat
          name="Moving time"
          value={hms(totals.timer)}
          change={formatChange(change('timer'), short, 1)}
        />
        <Stat isExtra name="Paused time" value={hms(totals.elapsed - totals.timer)} />
        <Stat
          name="Average speed"
          value={speed(averageSpeed(totals))}
          unit={speedUnit()}
          change={formatChange(averageSpeed(totals) - averageSpeed(recorded), speed, 0.0139)}
        />
        <Stat
          name="Climbing"
          value={climb(totals.ascent)}
          unit={climbUnit()}
          change={formatChange(change('ascent'), climb, 1)}
        />
        <Stat
          name="Calories"
          value={whole(totals.calories)}
          change={formatChange(change('calories'), whole, 1)}
        />
      </dl>
      <Choice
        label="Units"
        value={miles.value ? 'mi' : 'km'}
        options={[
          ['km', 'km'],
          ['mi', 'miles'],
        ]}
        onChange={unit => setMiles(unit === 'mi')}
      />
    </div>
  );
}

interface StatProps {
  name: string;
  value: string;
  unit?: string;
  change?: string | null;
  isExtra?: boolean;
}

function Stat({ name, value, unit, change, isExtra }: StatProps) {
  const isMore = change?.startsWith('+');
  return (
    <div class={isExtra ? 'stat extra' : 'stat'}>
      <dt>{name}</dt>
      <dd>
        <span class="value">
          {value}
          {unit && <small> {unit}</small>}
        </span>
        {change && <span class={isMore ? 'change' : 'change less'}>{change}</span>}
      </dd>
    </div>
  );
}

/**
 * Hides the extra numbers if there would be one row less without them. Returns a ref for the box
 * around them.
 */
function useHiddenExtraStats(openRide: OpenRide) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    const update = () => {
      box.classList.remove('tight');
      const fullHeight = box.offsetHeight;
      box.classList.add('tight');
      const savesRow = box.offsetHeight < fullHeight;
      box.classList.toggle('tight', savesRow);
    };
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(box);
    return () => resizeObserver.disconnect();
  }, [openRide, miles.value]);
  return ref;
}
