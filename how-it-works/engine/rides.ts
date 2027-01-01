import type { SynthOptions } from '../../src/demo/synth';

const HOUR = 3600;
const DAY = 24 * HOUR;
/** The rider sets off at six in the morning and stops for the night at half past nine. */
const DAY_ON_THE_BIKE = 15.5 * HOUR;
const NIGHT = 8 * HOUR;

/** A short break every 40 minutes, but not at night. */
const breaks = Array.from({ length: 149 }, (_, i) => ({
  at: 1300 + i * 2400,
  rest: 20 + ((i * 37) % 260),
})).filter(({ at }) => at % DAY < DAY_ON_THE_BIKE);

const [firstNight, ...otherNights] = [0, 1, 2, 3].map(day => ({
  at: day * DAY + DAY_ON_THE_BIKE,
  rest: NIGHT,
}));

/** 100 hours. After the first night, the rider forgets to resume the recording for 40 minutes. */
export const LARGE_RIDE: SynthOptions = {
  seconds: 100 * HOUR,
  start: '2026-06-14T06:00:00',
  utcOffset: 2 * HOUR,
  seed: 11,
  stops: [...breaks, { ...firstNight, forgot: 2400 }, ...otherNights],
};
