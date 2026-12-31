import { effect } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import type { Stop } from '../core/pauses';
import type { OpenRide } from '../engine/engine';
import { pickFile } from './app';
import { Choice, Icon, TimeField } from './controls';
import { add, canRedo, canUndo, choose, include, redo, release, remove, undo } from './edit';
import {
  climb,
  climbUnit,
  day,
  hms,
  km,
  inUnits,
  miles,
  reach,
  setMiles,
  short,
  speed,
  speedUnit,
  unit,
  when,
  whole,
  words,
} from './format';
import { inset } from './map';
import { interrupt } from './opening';
import { ProblemNote } from './problem';
import { RouteCard } from './routecard';
import { outputName, prepareFile, save, saved, saveProblem, saving } from './save';
import { Pause, Up } from './sign';
import { addAround, focus, showAll, shown, view, wide, zoom, zoomed } from './stage';
import {
  adding,
  changed,
  dragging,
  forgotten,
  type Group,
  lead,
  mainGroups,
  minorGroups,
  others,
  pauseOver,
  pauses,
  picked,
  type Piece,
  selected,
  stops,
  totals,
} from './store';
import { Overview, Timeline } from './timeline';

const many = (n: number, one: string, more: string) => (n === 1 ? one : `${n} ${more}`);

/** Shows a pause in the timeline and opens its controls, in the list or in the card this was pressed in. */
function pick(r: OpenRide, p: Piece, from?: EventTarget | null) {
  interrupt();
  adding.value = false;
  selected.value = p.id;
  if (!(from as Element | null)?.closest('.picked')) picked.value = null;
  focus(p.start - r.t0, p.end - r.t0);
}

/** What the search found, in a sentence or two. Worked out once, when the ride opens. */
function finding(r: OpenRide): [title: string, text: string] {
  const found = forgotten.value.filter(g => g.sure),
    count = found.length,
    metres = found.reduce((a, g) => a + g.metres, 0),
    long = stops.value.length;
  if (lead.value === 'ridden') {
    return [
      `You rode ${reach(metres)} ${count === 1 ? 'while paused' : `during ${count} pauses`}`,
      (count === 1
        ? 'The ride below already counts it. Check the pause, then save.'
        : 'The ride below already counts all of it. Check the pauses, then save.') +
        (long
          ? ` The timer also ran on through ${many(long, 'a long stop', 'long stops')}, listed below.`
          : ''),
    ];
  }
  if (lead.value === 'stops') {
    const still = words(stops.value.reduce((a, q) => a + q.end - q.start, 0));
    return [
      `The timer ran on through ${many(long, 'a long stop', 'long stops')}`,
      (long === 1
        ? `It lasted ${still}. Pause it if it should not count.`
        : `They add up to ${still}. Pause the ones that should not count.`) +
        (count
          ? ` You also rode ${reach(metres)} before pressing resume. The ride already counts that.`
          : ''),
    ];
  }
  if (r.ride.found.length)
    return [
      'No forgotten pause in this ride',
      'One pause holds movement that does not look like riding. Have a look at it below.',
    ];
  if (!r.ride.recorded.length)
    return [
      'This ride has no pauses',
      'The timer ran from start to finish. You can add a pause below.',
    ];
  return [
    'No forgotten pause in this ride',
    'Every pause fits a real stop. You can still change them below.',
  ];
}

function Stat({
  name,
  value,
  unit: u,
  change,
  extra,
}: {
  name: string;
  value: string;
  unit?: string;
  change: string | null;
  extra?: boolean;
}) {
  return (
    <div class={extra ? 'stat extra' : 'stat'}>
      <dt>{name}</dt>
      <dd>
        <span class="value">
          {value}
          {u && <small> {u}</small>}
        </span>
        {change && <span class={`change${change.startsWith('+') ? '' : ' less'}`}>{change}</span>}
      </dd>
    </div>
  );
}

function Stats({ r }: { r: OpenRide }) {
  const box = useRef<HTMLDivElement>(null);
  // The paused time is an extra. It gives way if it would cost another row.
  useLayoutEffect(() => {
    const el = box.current!,
      fit = () => {
        el.classList.remove('tight');
        const all = el.offsetHeight;
        el.classList.add('tight');
        if (el.offsetHeight === all) el.classList.remove('tight');
      };
    const size = new ResizeObserver(fit);
    size.observe(el);
    return () => size.disconnect();
  }, [r, miles.value]);
  const t = shown.value ?? r.stored,
    o = r.stored,
    pace = (x: typeof o) => (x.timer ? x.distance / x.timer : 0);
  const delta = (by: number, text: (x: number) => string, least: number) =>
    Math.abs(by) < least ? null : (by > 0 ? '+' : '\u2212') + text(Math.abs(by));
  const digits = inUnits(t.distance) >= 100 ? 1 : 2,
    step = miles.value ? 1609 : 1000;
  return (
    <div class="stats" ref={box}>
      <dl>
        <Stat
          name="Distance"
          value={km(t.distance, digits)}
          unit={unit()}
          change={delta(t.distance - o.distance, km, step / 200)}
        />
        <Stat name="Moving time" value={hms(t.timer)} change={delta(t.timer - o.timer, short, 1)} />
        <Stat extra name="Paused time" value={hms(t.elapsed - t.timer)} change={null} />
        <Stat
          name="Average speed"
          value={speed(pace(t))}
          unit={speedUnit()}
          change={delta(pace(t) - pace(o), speed, 0.0139)}
        />
        <Stat
          name="Climbing"
          value={climb(t.ascent)}
          unit={climbUnit()}
          change={delta(t.ascent - o.ascent, climb, 1)}
        />
        <Stat
          name="Calories"
          value={whole(t.calories)}
          change={delta(t.calories - o.calories, whole, 1)}
        />
      </dl>
      <Choice
        label="Units"
        value={miles.value ? 'mi' : 'km'}
        options={[
          ['km', 'km'],
          ['mi', 'miles'],
        ]}
        onChange={v => setMiles(v === 'mi')}
      />
    </div>
  );
}

/** Switches drawing on and off. The keyboard cannot draw, so it adds a pause in the middle of the view. */
function addPause(r: OpenRide, e: MouseEvent) {
  interrupt();
  if (!e.detail) {
    pick(r, addAround((view.from + view.to) / 2));
    return;
  }
  adding.value = !adding.value;
  if (adding.value)
    document.querySelector('.band')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function Band({ r }: { r: OpenRide }) {
  const chart = useRef<HTMLDivElement>(null),
    strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const a = new Timeline(chart.current!),
      b = new Overview(strip.current!);
    return () => {
      a.destroy();
      b.destroy();
    };
  }, []);
  return (
    <section class="band" aria-label="Timeline">
      <div class="tools">
        <button
          type="button"
          class="tool"
          aria-label="Undo"
          title="Undo"
          disabled={!canUndo.value}
          onClick={undo}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          class="tool"
          aria-label="Redo"
          title="Redo"
          disabled={!canRedo.value}
          onClick={redo}
        >
          <Icon name="redo" />
        </button>
        <button
          type="button"
          class="tool new"
          aria-pressed={adding.value}
          title="Press, then drag over the timeline. Or just hold Shift and drag."
          aria-label="Add a pause"
          onClick={e => addPause(r, e)}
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
        <button
          type="button"
          class="tool"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={!zoomed.value}
          onClick={() => {
            interrupt();
            zoom(2);
          }}
        >
          <Icon name="minus" />
        </button>
        <button
          type="button"
          class="tool"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => {
            interrupt();
            zoom(0.5);
          }}
        >
          <Icon name="plus" />
        </button>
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

/** The two ends of a pause, to set by the second. */
function Ends({ r, p, children }: { r: OpenRide; p: Piece; children?: ComponentChildren }) {
  return (
    <div class="edit">
      <TimeField r={r} p={p} edge="start" label="Stopped at" />
      {!p.open && <TimeField r={r} p={p} edge="end" label="Rode on at" />}
      {children}
    </div>
  );
}

const range = (r: OpenRide, a: number, b: number) =>
  `${when(r, a)} to ${b - a >= 86400 ? when(r, b) : when(r, b).split(' ').pop()}`;

/** One pause in a list. Opens to show its two ends. */
function PauseRow({ r, p }: { r: OpenRide; p: Piece }) {
  const open = selected.value === p.id;
  return (
    <li class={open ? 'row open' : 'row'}>
      <button
        type="button"
        class="head"
        aria-expanded={open}
        onClick={e => {
          if (open) selected.value = null;
          else pick(r, p, e.currentTarget);
        }}
      >
        <span>
          {p.open ? `${when(r, p.start)} to the end of the ride` : range(r, p.start, p.end)}
        </span>
        <span class="long">{words(p.end - p.start)}</span>
      </button>
      {open && (
        <Ends r={r} p={p}>
          <button type="button" class="plain" onClick={() => remove(p.id)}>
            Remove this pause
          </button>
        </Ends>
      )}
    </li>
  );
}

/** What happened during a pause that holds movement. */
function story({ recorded: p, suggested, movements, metres, sure }: Group): string {
  const first = suggested[0],
    rides = movements.filter(m => !m.doubt);
  if (!sure) {
    const m = movements.reduce((a, x) => (x.metres > a.metres ? x : a));
    return m.doubt === 'walking'
      ? `The bike moved ${reach(m.metres)} at walking pace.`
      : `The bike moved ${reach(m.metres)} without pedalling. Was it on a ferry, in a train or in a car?`;
  }
  const ended = p.open ? ' It never started again.' : '';
  if (first?.start !== p.start) return `You rode ${reach(metres)} during this pause.${ended}`;
  return `You stood for ${words(first.end - first.start)}, then rode ${reach(metres)} ${rides.length === 1 && !p.open && rides[0].end >= p.end - 1 ? 'before the timer started again.' : 'with the timer still off.'}${ended}`;
}

function GroupCard({ r, g }: { r: OpenRide; g: Group }) {
  // Next to clear riding there can be movement that is not so clear.
  const asked = g.sure
    ? g.movements.filter(m => m.doubt && g.pieces.some(p => m.start >= p.start && m.end <= p.end))
    : [];
  return (
    <section class="found">
      <h2>
        {g.sure ? 'Forgotten pause' : 'Movement during a pause'}, {when(r, g.recorded.start, false)}
      </h2>
      <p>{story(g)}</p>
      {asked.map(m => (
        <p key={m.start}>
          The bike also moved {reach(m.metres)}{' '}
          {m.doubt === 'walking' ? 'at walking pace' : 'without pedalling'}.{' '}
          <button
            type="button"
            class="plain"
            onClick={() => {
              interrupt();
              include(g.src, m);
              focus(m.start - r.t0, m.end - r.t0);
            }}
          >
            Count it as riding
          </button>
        </p>
      ))}
      <Choice
        label="This pause"
        value={g.state}
        options={
          g.sure
            ? [
                ['suggested', 'Repaired'],
                ['recorded', 'As recorded'],
              ]
            : [
                ['recorded', 'Leave it out'],
                ['counted', 'Count it as riding'],
              ]
        }
        onChange={v => {
          interrupt();
          choose(g, v);
          focus(g.recorded.start - r.t0, g.recorded.end - r.t0);
        }}
      />
      <ul class="rows">
        {g.pieces.map(p => (
          <PauseRow key={p.id} r={r} p={p} />
        ))}
      </ul>
      {!g.pieces.length && <p class="quiet">This pause is gone. The timer now runs through.</p>}
    </section>
  );
}

/** A long stop with the timer running. It can be paused, and let go again. */
function StopRow({ r, q }: { r: OpenRide; q: Stop }) {
  const p = pauseOver(q),
    open = !!p && selected.value === p.id;
  const look = () => {
    if (p) pick(r, p);
    else {
      interrupt();
      selected.value = null;
      picked.value = null;
      focus(q.start - r.t0, q.end - r.t0);
    }
  };
  return (
    <li class={open ? 'row open' : 'row'}>
      <button type="button" class="head" onClick={look}>
        <span>{p ? range(r, p.start, p.end) : range(r, q.start, q.end)}</span>
        <span class="long">{words(p ? p.end - p.start : q.end - q.start)}</span>
      </button>
      <StopSwitch r={r} q={q} p={p} />
      {open && <Ends r={r} p={p} />}
    </li>
  );
}

const StopSwitch = ({ r, q, p }: { r: OpenRide; q: Stop; p?: Piece }) => (
  <button
    type="button"
    class={p ? 'soft strong' : 'soft'}
    aria-pressed={!!p}
    aria-label={`Pause at ${when(r, q.start)}`}
    onClick={e => {
      interrupt();
      if (p) release(q);
      else pick(r, add(q), e.currentTarget);
    }}
  >
    {p ? 'Paused' : 'Pause'}
  </button>
);

/** What was picked on the timeline or the map, with its controls. Over the large map, whatever is selected. */
function Picked({ r }: { r: OpenRide }) {
  const box = useRef<HTMLElement>(null),
    big = wide.value,
    from = picked.value,
    p = pauses.value.find(x => x.id === selected.value);
  const q = from?.stop ?? (p && stops.value.find(x => pauseOver(x) === p)),
    over = q && pauseOver(q),
    g = p && forgotten.value.find(x => x.src === p.src);
  const shows = (!!p || !!from?.stop) && (big || (!!from && !(g && mainGroups.value.includes(g))));
  // The large map keeps clear of the card.
  useLayoutEffect(() => {
    if (!big || !shows) return;
    const measure = () => {
      const c = box.current!.getBoundingClientRect(),
        sheet = c.width > innerWidth * 0.9;
      inset.value = sheet ? { left: 0, bottom: c.height } : { left: c.right, bottom: 0 };
    };
    const size = new ResizeObserver(measure);
    size.observe(box.current!);
    return () => {
      size.disconnect();
      inset.value = { left: 0, bottom: 0 };
    };
  }, [big, shows]);
  if (!shows) return null;
  return (
    <section class="picked" ref={box} aria-label="Picked on the map or the timeline">
      <button
        type="button"
        class="shut"
        aria-label="Close"
        title="Close"
        onClick={() => {
          selected.value = null;
          picked.value = null;
        }}
      >
        <Icon name="close" />
      </button>
      {g ? (
        <GroupCard r={r} g={g} />
      ) : q ? (
        <section class="found">
          <h2>Long stop, {when(r, q.start, false)}</h2>
          <p>
            {over
              ? `Paused for ${words(over.end - over.start)}.`
              : `You stood for ${words(q.end - q.start)} and the timer ran on.`}
          </p>
          <p>
            <StopSwitch r={r} q={q} p={over} />
          </p>
          {over && <Ends r={r} p={over} />}
        </section>
      ) : (
        <section class="found">
          <h2>Pause, {when(r, p!.start, false)}</h2>
          <p>
            {words(p!.end - p!.start)}
            {p!.open && ', to the end of the ride'}
          </p>
          <Ends r={r} p={p!}>
            <button type="button" class="plain" onClick={() => remove(p!.id)}>
              Remove this pause
            </button>
          </Ends>
        </section>
      )}
    </section>
  );
}

function Stops({ r }: { r: OpenRide }) {
  const all = stops.value,
    left = all.filter(q => !pauseOver(q)),
    still = all.reduce((a, q) => a + q.end - q.start, 0);
  return (
    <Fold
      open={lead.value === 'stops'}
      title={
        <>
          {many(all.length, 'One long stop', 'long stops')} with the timer running{' '}
          <span class="long">{words(still)}</span>
        </>
      }
    >
      {all.length > 1 && (
        <p class="act">
          <button
            type="button"
            class="soft"
            disabled={!left.length}
            onClick={() => {
              interrupt();
              add(...left);
              selected.value = null;
              showAll();
            }}
          >
            {left.length ? `Pause all ${left.length}` : 'All paused'}
          </button>
        </p>
      )}
      <ul class="rows">
        {all.map(q => (
          <StopRow key={q.start} r={r} q={q} />
        ))}
      </ul>
    </Fold>
  );
}

/** A section that opens on demand. Its rows are only built once it is open. */
function Fold({
  title,
  open,
  children,
}: {
  title: ComponentChildren;
  open?: boolean;
  children: ComponentChildren;
}) {
  return (
    <details class="fold" open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** What the page leads with. */
function Main({ r }: { r: OpenRide }) {
  const main = mainGroups.value;
  return main.length ? (
    <section class="lists main" aria-label="Forgotten pauses">
      <div class="founds">
        {main.map(g => (
          <GroupCard key={g.src} r={r} g={g} />
        ))}
      </div>
    </section>
  ) : null;
}

function Lists({ r }: { r: OpenRide }) {
  const main = mainGroups.value,
    minor = minorGroups.value,
    rest = others.value;
  const time = (list: Piece[]) => (
    <span class="long">{words(list.reduce((a, p) => a + p.end - p.start, 0))}</span>
  );
  return (
    <section class="lists rest" aria-label="Pauses">
      {stops.value.length > 0 && <Stops r={r} />}
      {minor.length > 0 && (
        <Fold
          title={many(
            minor.length,
            `One ${main.length ? 'more ' : ''}pause with movement in it`,
            `${main.length ? 'more ' : ''}pauses with movement in them`,
          )}
        >
          <div class="founds">
            {minor.map(g => (
              <GroupCard key={g.src} r={r} g={g} />
            ))}
          </div>
        </Fold>
      )}
      {rest.length > 0 && (
        <Fold
          open={lead.value === 'none' && !main.length && rest.length < 8}
          title={
            <>
              {many(
                rest.length,
                main.length || minor.length ? 'One other pause' : 'One pause',
                main.length || minor.length ? 'other pauses' : 'pauses',
              )}{' '}
              {time(rest)}
            </>
          }
        >
          <ul class="rows">
            {rest.map(p => (
              <PauseRow key={p.id} r={r} p={p} />
            ))}
          </ul>
        </Fold>
      )}
      <p class="act">
        <button
          type="button"
          class={adding.value ? 'soft strong' : 'soft'}
          aria-pressed={adding.value}
          onClick={e => addPause(r, e)}
        >
          <Icon name="plus" />
          Add a pause
        </button>
        {adding.value && <span class="next">Now drag over the timeline.</span>}
      </p>
    </section>
  );
}

function SaveBar() {
  if (!changed.value) return null;
  return (
    <div class="savebar">
      {saveProblem.value && <p role="alert">{saveProblem.value}</p>}
      <button type="button" class="save" disabled={saving.value} onClick={() => void save()}>
        Save repaired ride
      </button>
    </div>
  );
}

function SavedDialog({ r, onLeave }: { r: OpenRide; onLeave(): void }) {
  const box = useRef<HTMLDialogElement>(null),
    s = saved.value;
  useEffect(() => {
    if (s) box.current?.showModal();
    else box.current?.close();
  }, [s]);
  const t = totals.value,
    metres = t ? t.distance - r.stored.distance : 0;
  return (
    <dialog
      ref={box}
      class="saved"
      aria-labelledby="saved"
      onClose={() => {
        saved.value = null;
      }}
      onClick={e => {
        if (e.target === box.current) box.current!.close();
      }}
    >
      {s && (
        <div>
          <div class="sign small" aria-hidden="true">
            <span class="to">
              {metres > 5 ? (
                <>
                  <Up />
                  {reach(metres).replace('\u00a0', ' ')}
                </>
              ) : (
                <Up />
              )}
            </span>
            <span class="from">
              <span class="struck">Pause</span>
            </span>
          </div>
          <h2 id="saved">{s.how === 'shared' ? 'Ride handed over' : 'Ride saved'}</h2>
          <p>
            <b class="file">{s.name}</b>
          </p>
          {r.madeUp ? (
            <p>This ride is made up, so better not upload it anywhere.</p>
          ) : (
            <>
              <p>To replace the ride online:</p>
              <ol>
                <li>
                  Delete the old one from Strava or wherever you keep it. Otherwise the new file is
                  refused as a duplicate.
                </li>
                <li>Upload the repaired .fit file.</li>
              </ol>
            </>
          )}
          <p class="actions">
            <button type="button" class="soft strong" onClick={() => box.current!.close()}>
              Done
            </button>
            <button
              type="button"
              class="soft"
              onClick={() => {
                box.current!.close();
                onLeave();
              }}
            >
              Repair another ride
            </button>
          </p>
        </div>
      )}
    </dialog>
  );
}

/** Everything about one ride. */
export function Editor({ r, onLeave }: { r: OpenRide; onLeave(): void }) {
  const [title, text] = useMemo(() => finding(r), [r, miles.value]),
    head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    head.current?.focus({ preventScroll: true });
  }, [r]);
  // Repairs the file while the rider is still looking, so that saving takes no time.
  useEffect(() => {
    let timer = 0;
    const stop = effect(() => {
      void pauses.value;
      const busy = dragging.value;
      clearTimeout(timer);
      if (!busy)
        timer = window.setTimeout(() => {
          if (changed.peek()) prepareFile().catch(() => {});
        }, 700);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
  return (
    <main class={`editor${wide.value ? ' wide' : ''}`}>
      <header class="bar">
        <button type="button" class="home" onClick={onLeave}>
          <Pause />
          <span class="unseen">Unpause, back to the start</span>
        </button>
        <p class="ride">
          <b>{r.madeUp ? 'Made-up ride' : r.name}</b>
          <span>{day(r)}</span>
        </p>
        <button type="button" class="soft" onClick={pickFile}>
          <Icon name="open" />
          <span>Open another ride</span>
        </button>
      </header>
      <ProblemNote />
      <div class="top">
        <div class="finding">
          <h1 ref={head} tabIndex={-1}>
            {title}
          </h1>
          <p>{text}</p>
        </div>
        <SaveBar />
      </div>
      <Stats r={r} />
      <Band r={r} />
      <div class="lower">
        <Main r={r} />
        {r.route.points > 20 && <RouteCard key={r.name + r.t0} r={r} />}
        <Picked r={r} />
        <Lists r={r} />
        <footer>
          <p>
            The ride never leaves this device. The saved file is {outputName()}; the original stays
            as it is.
          </p>
          <p>
            Restored distance, climbing and calories are estimates based on the rest of the ride.
          </p>
          <p>Unpause is not affiliated with Wahoo Fitness or Strava.</p>
        </footer>
      </div>
      <SavedDialog r={r} onLeave={onLeave} />
    </main>
  );
}
