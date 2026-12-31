/**
 * Makes up rides in the layout a Wahoo ELEMNT writes: for the sample ride on the start screen and for tests.
 * Nothing here is recorded data.
 */

import { crc16 } from '../core/crc';
import { FIT_EPOCH } from '../core/fit-file';

type FieldSpec = [num: number, size: number, base: number];
type DevSpec = [num: number, size: number, dev: number];

const U8 = 0x02,
  I8 = 0x01,
  ENUM = 0x00,
  U16 = 0x84,
  I16 = 0x83,
  U32 = 0x86,
  I32 = 0x85,
  STR = 0x07;

class Writer {
  private bytes = new Uint8Array(1 << 20);
  private view = new DataView(this.bytes.buffer);
  private p = 14;
  private layout = '';

  private room(n: number) {
    if (this.p + n < this.bytes.length) return;
    const b = new Uint8Array(this.bytes.length * 2);
    b.set(this.bytes);
    this.bytes = b;
    this.view = new DataView(b.buffer);
  }

  /** Like the device: one local type, a new definition whenever the layout changes, big-endian. */
  put(
    number: number,
    fields: FieldSpec[],
    values: (number | string | number[])[],
    dev: DevSpec[] = [],
  ) {
    const key = `${number}|${fields.join()}|${dev.join()}`;
    this.room(2048);
    if (key !== this.layout) {
      this.layout = key;
      this.view.setUint8(this.p, dev.length ? 0x60 : 0x40);
      this.view.setUint8(this.p + 2, 1);
      this.view.setUint16(this.p + 3, number);
      this.view.setUint8(this.p + 5, fields.length);
      this.p += 6;
      for (const f of fields) for (const v of f) this.view.setUint8(this.p++, v);
      if (dev.length) {
        this.view.setUint8(this.p++, dev.length);
        for (const f of dev) for (const v of f) this.view.setUint8(this.p++, v);
      }
    }
    this.view.setUint8(this.p++, 0);
    const all: FieldSpec[] = [...fields, ...dev.map(([n, s]): FieldSpec => [n, s, U16])];
    all.forEach(([, size, base], i) => {
      const v = values[i];
      if (typeof v === 'string') {
        for (let k = 0; k < size; k++)
          this.view.setUint8(this.p + k, k < v.length ? v.charCodeAt(k) : 0);
      } else {
        const list = Array.isArray(v) ? v : [v],
          w = size / list.length;
        list.forEach((x, k) => {
          const at = this.p + k * w;
          if (w === 1) base === I8 ? this.view.setInt8(at, x) : this.view.setUint8(at, x);
          else if (w === 2) base === I16 ? this.view.setInt16(at, x) : this.view.setUint16(at, x);
          else base === I32 ? this.view.setInt32(at, x) : this.view.setUint32(at, x);
        });
      }
      this.p += size;
    });
  }

  finish(): Uint8Array {
    const b = this.bytes,
      v = this.view;
    b.set([14, 0x20, 0xeb, 0x07], 0);
    v.setUint32(4, this.p - 14, true);
    b.set([0x2e, 0x46, 0x49, 0x54], 8);
    v.setUint16(12, crc16(b, 0, 12), true);
    v.setUint16(this.p, crc16(b, 0, this.p), true);
    return b.slice(0, this.p + 2);
  }
}

export interface SynthOptions {
  seconds: number;
  /** Local start time, e.g. '2026-06-14T09:12:00'. */
  start: string;
  utcOffset: number;
  /** Stops: when, how long, and for how long the rider then forgot to resume. */
  stops: { at: number; rest: number; forgot?: number }[];
  /** The rider never resumes after the last stop. */
  neverResumes?: boolean;
  seed?: number;
}

/** A small, repeatable random source. */
export function createRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function synthRide(o: SynthOptions): Uint8Array {
  const rnd = createRandom(o.seed ?? 3),
    w = new Writer();
  const utc = Date.parse(o.start + 'Z') / 1000 - o.utcOffset - FIT_EPOCH,
    total = o.seconds;

  // Terrain and speed: a few long waves for the hills, noise for wind and mood, zero at the stops.
  const hill = Array.from({ length: 5 }, (_, k) => ({
    f: (k + 1.3) / 5200,
    p: rnd() * 6.28,
    a: 34 / (k + 1),
  }));
  const height = (m: number) => 96 + hill.reduce((h, x) => h + x.a * Math.sin(m * x.f + x.p), 0);
  const stops = [...o.stops].sort((a, b) => a.at - b.at);
  const speed = new Float64Array(total),
    power = new Float64Array(total),
    metres = new Float64Array(total + 1);
  let mood = 0,
    gust = 0,
    stop = 0;
  for (let t = 0; t < total; t++) {
    mood += (rnd() - 0.5) * 0.05 - mood * 0.004;
    gust += (rnd() - 0.5) * 0.5 - gust * 0.12;
    while (stop < stops.length && t >= stops[stop].at + stops[stop].rest) stop++;
    const s = stops[stop],
      prev = stops[stop - 1];
    const slope = (height(metres[t] + 25) - height(metres[t] - 25)) / 50;
    let v = Math.min(15.5, Math.max(2.6, 7.4 - slope * 62 + mood * 3 + gust));
    const before = s ? s.at - t : 1e9,
      after = prev ? t - prev.at - prev.rest : t + 3;
    if (before <= 0) v = 0;
    else v = Math.min(v, before * 0.95, 0.9 + after * 0.62);
    speed[t] = v;
    power[t] =
      v && slope > -0.03 && before > 7
        ? Math.max(0, 62 + v * 9 + slope * 1900 + (rnd() - 0.5) * 70)
        : 0;
    metres[t + 1] = metres[t] + v;
  }

  // Route: a closed wavy loop, walked along by distance. It lies in the open sea, on purpose.
  const loop = Math.max(6000, metres[total] / Math.max(1, Math.round(metres[total] / 90000)));
  const wave = Array.from({ length: 7 }, (_, k) => ({
    k: k + 2,
    p: rnd() * 6.28,
    a: 0.3 / (k + 1.6),
  }));
  const steps = 4000,
    xs = new Float64Array(steps + 1),
    ys = new Float64Array(steps + 1),
    len = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI,
      r = 1 + wave.reduce((q, x) => q + x.a * Math.sin(x.k * a + x.p), 0);
    xs[i] = r * Math.cos(a) * 1.25;
    ys[i] = r * Math.sin(a);
    if (i) len[i] = len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  }
  const scale = loop / len[steps];
  let leg = 0;
  const place = (m: number): [number, number] => {
    const x = (m % loop) / scale;
    if (len[leg] > x) leg = 0;
    while (leg < steps - 1 && len[leg + 1] < x) leg++;
    const f = (x - len[leg]) / (len[leg + 1] - len[leg] || 1);
    return [
      (xs[leg] + f * (xs[leg + 1] - xs[leg])) * scale,
      (ys[leg] + f * (ys[leg + 1] - ys[leg])) * scale,
    ];
  };
  const semi = (metresNorth: number) => Math.round((metresNorth / 111195) * (2 ** 31 / 180));

  w.put(
    0,
    [
      [4, 4, U32],
      [0, 1, ENUM],
      [1, 2, U16],
      [2, 2, U16],
    ],
    [utc, 4, 32, 43],
  );
  for (const [dev, num, name] of [
    [12, 0, 'ascent'],
    [0, 4, 'descent'],
  ] as const)
    w.put(
      206,
      [
        [0, 1, U8],
        [1, 1, U8],
        [2, 1, U8],
        [3, 10, STR],
        [8, 2, STR],
      ],
      [dev, num, U16, name, 'm'],
    );
  const event = (t: number, type: number, trigger: number) =>
    w.put(
      21,
      [
        [253, 4, U32],
        [0, 1, ENUM],
        [1, 1, ENUM],
        [3, 4, U32],
      ],
      [utc + t, 0, type, trigger],
    );
  event(0, 0, 0);
  w.put(
    23,
    [
      [27, 12, STR],
      [0, 1, U8],
      [2, 2, U16],
      [253, 4, U32],
    ],
    ['ELEMNT BOLT', 0, 32, utc],
  );
  const hrTops = [125, 138, 152, 165, 254],
    powerTops = [112, 152, 182, 212, 242, 65534];
  hrTops.forEach((v, i) =>
    w.put(
      8,
      [
        [254, 2, U16],
        [1, 1, U8],
      ],
      [i, v],
    ),
  );
  powerTops.forEach((v, i) =>
    w.put(
      9,
      [
        [254, 2, U16],
        [1, 2, U16],
      ],
      [i, v],
    ),
  );

  const FIELDS: FieldSpec[] = [
    [253, 4, U32],
    [0, 4, I32],
    [1, 4, I32],
    [31, 1, U8],
    [2, 2, U16],
    [9, 2, I16],
    [5, 4, U32],
    [3, 1, U8],
    [33, 2, U16],
    [4, 1, U8],
    [6, 2, U16],
    [7, 2, U16],
    [13, 1, I8],
  ];
  let paused = false,
    manual = false,
    resumeAt = 0,
    index = 0,
    timer = 0,
    cm = 0,
    joules = 0,
    up = 0,
    down = 0,
    ref = height(0),
    heart = 96;
  let lastStop = total,
    hrSum = 0,
    powerMax = 0,
    speedMax = 0,
    heartMax = 0;
  const hrZones = hrTops.map(() => 0),
    powerZones = powerTops.map(() => 0);
  for (let t = 0; t < total; t++) {
    const s = stops[index];
    if (!paused && s && t >= s.at) {
      paused = true;
      manual = s.forgot !== undefined || (o.neverResumes === true && index === stops.length - 1);
      resumeAt =
        o.neverResumes && index === stops.length - 1 ? Infinity : s.at + s.rest + (s.forgot ?? 0);
      event(t, 1, manual ? 0 : 1);
      lastStop = t;
      index++;
    } else if (paused && t >= resumeAt) {
      paused = false;
      event(t, 0, manual ? 0 : 1);
      while (index < stops.length && stops[index].at < t) index++;
    }
    const v = Math.round(speed[t] * 1000),
      p = Math.round(power[t]),
      alt = height(metres[t]);
    heart += ((v ? 92 + p * 0.31 : 88) - heart) * 0.03 + (rnd() - 0.5) * 0.8;
    const hr = Math.round(heart);
    if (!paused) {
      timer++;
      cm += speed[t] * 100;
      joules += p;
      if (alt - ref >= 1) {
        up += alt - ref;
        ref = alt;
      } else if (ref - alt >= 1) {
        down += ref - alt;
        ref = alt;
      }
      hrSum += hr;
      powerMax = Math.max(powerMax, p);
      speedMax = Math.max(speedMax, v);
      heartMax = Math.max(heartMax, hr);
      hrZones[hrTops.findIndex(x => hr <= x)] += 1000;
      powerZones[powerTops.findIndex(x => p <= x)] += 1000;
    }
    const [x, y] = place(metres[t]);
    w.put(
      paused ? 65280 : 20,
      FIELDS,
      [
        utc + t,
        semi(y) + 119304647 /* 10 degrees north */,
        semi(x) - 417566264 /* 35 degrees west */,
        5,
        Math.round((alt + 500) * 5),
        Math.round(((height(metres[t] + 10) - height(metres[t] - 10)) / 20) * 10000),
        Math.round(cm),
        hr,
        Math.round(joules / 985),
        p ? 78 + Math.round(gust * 4) : 0,
        v,
        p,
        18,
        Math.round(up),
        Math.round(down),
      ],
      [
        [0, 2, 12],
        [4, 2, 0],
      ],
    );
  }
  return finishRide();

  function finishRide() {
    const end = utc + (paused ? lastStop : total),
      elapsed = (end - utc) * 1000,
      dist = Math.round(cm),
      z = Math.max(1, timer);
    if (!paused) event(total, 1, 1);
    const totals: [FieldSpec, number | number[]][] = [
      [[2, 4, U32], utc],
      [[7, 4, U32], elapsed],
      [[8, 4, U32], timer * 1000],
      [[9, 4, U32], dist],
      [[11, 2, U16], Math.round(joules / 985)],
    ];
    const rest = (n: {
      avgSpeed: number;
      maxSpeed: number;
      avgHr: number;
      maxHr: number;
      avgPower: number;
      maxPower: number;
      up: number;
      down: number;
      work: number;
      hr: number;
      pw: number;
    }): [FieldSpec, number | number[]][] => [
      [[n.avgSpeed, 2, U16], Math.round((dist * 10) / z)],
      [[n.maxSpeed, 2, U16], speedMax],
      [[n.avgHr, 1, U8], Math.round(hrSum / z)],
      [[n.maxHr, 1, U8], heartMax],
      [[n.avgPower, 2, U16], Math.round(joules / z)],
      [[n.maxPower, 2, U16], powerMax],
      [[n.up, 2, U16], Math.round(up)],
      [[n.down, 2, U16], Math.round(down)],
      [[n.work, 4, U32], joules],
      [[n.hr, 20, U32], hrZones],
      [[n.pw, 24, U32], powerZones],
    ];
    const message = (
      number: number,
      head: [FieldSpec, number | number[]][],
      body: [FieldSpec, number | number[]][],
    ) => {
      const all = [...head, ...totals, ...body];
      w.put(
        number,
        all.map(x => x[0]),
        all.map(x => x[1]),
      );
    };
    message(
      19,
      [
        [[0, 1, ENUM], 9],
        [[1, 1, ENUM], 1],
        [[253, 4, U32], end],
      ],
      rest({
        avgSpeed: 13,
        maxSpeed: 14,
        avgHr: 15,
        maxHr: 16,
        avgPower: 19,
        maxPower: 20,
        up: 21,
        down: 22,
        work: 41,
        hr: 57,
        pw: 60,
      }),
    );
    w.put(
      21,
      [
        [253, 4, U32],
        [0, 1, ENUM],
        [1, 1, ENUM],
        [3, 4, U32],
      ],
      [end, 0, 4, 0],
    );
    message(
      18,
      [
        [[0, 1, ENUM], 8],
        [[1, 1, ENUM], 1],
        [[253, 4, U32], end],
      ],
      rest({
        avgSpeed: 14,
        maxSpeed: 15,
        avgHr: 16,
        maxHr: 17,
        avgPower: 20,
        maxPower: 21,
        up: 22,
        down: 23,
        work: 48,
        hr: 65,
        pw: 68,
      }),
    );
    w.put(
      34,
      [
        [253, 4, U32],
        [5, 4, U32],
        [1, 2, U16],
        [2, 1, ENUM],
        [3, 1, ENUM],
        [4, 1, ENUM],
        [0, 4, U32],
      ],
      [end, end + o.utcOffset, 1, 0, 26, 1, elapsed],
    );
    return w.finish();
  }
}
