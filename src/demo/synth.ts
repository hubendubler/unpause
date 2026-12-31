/** Creates made-up rides, for the sample on the start page and for the tests. */

import { FIT_EPOCH } from '../core/fit-file';
import { Device } from './device';

export interface SynthOptions {
  seconds: number;
  /** Local time, for example '2026-06-14T09:12:00'. */
  start: string;
  /** In seconds. */
  utcOffset: number;
  stops: Stop[];
  /** The rider does not start the timer again after the last stop. */
  neverResumes?: boolean;
  /** Rides with the same options and the same seed are identical. */
  seed?: number;
}

/** All in seconds. */
interface Stop {
  at: number;
  /** How long the rider stands still. */
  rest: number;
  /** How long the rider then rides until starting the timer again. */
  forgot?: number;
}

type Random = () => number;

export function synthRide(options: SynthOptions): Uint8Array {
  const { seconds, start, utcOffset } = options;
  const random = createRandom(options.seed ?? 3);
  const stops = [...options.stops].sort((a, b) => a.at - b.at);
  const heightAt = createHills(random);
  const { speed, power, distance, cadence } = simulateRiding(seconds, stops, heightAt, random);
  const positionAt = createLoop(distance[seconds], random);

  const startTime = Date.parse(`${start}Z`) / 1000 - utcOffset - FIT_EPOCH;
  const device = new Device(startTime, heightAt(0));
  const updateTimer = createRider(device, stops, options.neverResumes ?? false);
  let heartRate = 96;
  for (let second = 0; second < seconds; second++) {
    updateTimer(second);
    const effort = speed[second] ? 92 + Math.round(power[second]) * 0.31 : 88;
    heartRate += (effort - heartRate) * 0.03 + (random() - 0.5) * 0.8;
    const place = distance[second];
    device.record(second, {
      speed: speed[second],
      power: power[second],
      cadence: Math.round(power[second]) ? cadence : 0,
      heartRate,
      altitude: heightAt(place),
      slope: (heightAt(place + 10) - heightAt(place - 10)) / 20,
      position: positionAt(place),
    });
  }
  return device.finish(seconds, utcOffset);
}

/** Returns random numbers between 0 and 1. The same seed always leads to the same numbers. */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state ^ (state >>> 15), 1 | state);
    bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits;
    return ((bits ^ (bits >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * Returns a function that stops and starts the timer, but not always when the rider should do that.
 */
function createRider(device: Device, stops: Stop[], neverResumes: boolean) {
  let next = 0;
  let isManual = false;
  let resumeAt = 0;
  return (second: number) => {
    const stop = stops[next];
    if (!device.isPaused && stop && second >= stop.at) {
      const isForever = neverResumes && next === stops.length - 1;
      isManual = isForever || stop.forgot !== undefined;
      resumeAt = isForever ? Infinity : stop.at + stop.rest + (stop.forgot ?? 0);
      device.pause(second, isManual);
      next++;
    } else if (device.isPaused && second >= resumeAt) {
      device.resume(second, isManual);
      while (next < stops.length && stops[next].at < second) next++;
    }
  };
}

/** Returns the height in metres after a certain distance. */
function createHills(random: Random): (metres: number) => number {
  const waves = Array.from({ length: 5 }, (_, i) => ({
    frequency: (i + 1.3) / 5200,
    phase: random() * 6.28,
    height: 34 / (i + 1),
  }));
  return metres =>
    96 +
    waves.reduce(
      (sum, { frequency, phase, height }) => sum + height * Math.sin(metres * frequency + phase),
      0,
    );
}

/** Calculates the speed in m/s and the power in watts for every second. */
function simulateRiding(
  seconds: number,
  stops: Stop[],
  heightAt: (metres: number) => number,
  random: Random,
) {
  const speed = new Float64Array(seconds);
  const power = new Float64Array(seconds);
  const distance = new Float64Array(seconds + 1);
  let mood = 0; // changes slowly
  let gust = 0; // changes quickly
  let next = 0;
  for (let second = 0; second < seconds; second++) {
    mood += (random() - 0.5) * 0.05 - mood * 0.004;
    gust += (random() - 0.5) * 0.5 - gust * 0.12;
    while (next < stops.length && second >= stops[next].at + stops[next].rest) next++;
    const nextStop = stops[next];
    const lastStop = stops[next - 1];
    const untilStop = nextStop ? nextStop.at - second : Infinity;
    const sinceStop = lastStop ? second - lastStop.at - lastStop.rest : second + 3;

    const place = distance[second];
    const slope = (heightAt(place + 25) - heightAt(place - 25)) / 50;
    const freeSpeed = Math.min(15.5, Math.max(2.6, 7.4 - slope * 62 + mood * 3 + gust));
    const braking = untilStop * 0.95;
    const accelerating = 0.9 + sinceStop * 0.62;
    if (untilStop > 0) speed[second] = Math.min(freeSpeed, braking, accelerating);

    const isPedalling = speed[second] > 0 && slope > -0.03 && untilStop > 7;
    if (isPedalling) {
      const needed = 62 + speed[second] * 9 + slope * 1900;
      power[second] = Math.max(0, needed + (random() - 0.5) * 70);
    }
    distance[second + 1] = place + speed[second];
  }
  return { speed, power, distance, cadence: 78 + Math.round(gust * 4) };
}

/**
 * Returns the position after a certain distance on a wavy loop. Long rides go around several times.
 */
function createLoop(
  totalMetres: number,
  random: Random,
): (metres: number) => { x: number; y: number } {
  const rounds = Math.max(1, Math.round(totalMetres / 90000));
  const loopMetres = Math.max(6000, totalMetres / rounds);
  const waves = Array.from({ length: 7 }, (_, i) => ({
    count: i + 2,
    phase: random() * 6.28,
    height: 0.3 / (i + 1.6),
  }));

  const corners = 4000;
  const x = new Float64Array(corners + 1);
  const y = new Float64Array(corners + 1);
  /** The length of the loop up to each corner. */
  const length = new Float64Array(corners + 1);
  for (let i = 0; i <= corners; i++) {
    const angle = (i / corners) * 2 * Math.PI;
    const radius =
      1 +
      waves.reduce(
        (sum, { count, phase, height }) => sum + height * Math.sin(count * angle + phase),
        0,
      );
    x[i] = radius * Math.cos(angle) * 1.25;
    y[i] = radius * Math.sin(angle);
    if (i) length[i] = length[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
  }

  const scale = loopMetres / length[corners];
  // The rider only moves forward, so the search goes on where the last one ended.
  let corner = 0;
  return metres => {
    const place = (metres % loopMetres) / scale;
    if (length[corner] > place) corner = 0;
    while (corner < corners - 1 && length[corner + 1] < place) corner++;
    const share = (place - length[corner]) / (length[corner + 1] - length[corner] || 1);
    return {
      x: (x[corner] + share * (x[corner + 1] - x[corner])) * scale,
      y: (y[corner] + share * (y[corner + 1] - y[corner])) * scale,
    };
  };
}
