/** The ride of 100 hours. It is only created when the reader gets close to an example that needs it. */

import type { OpenRide } from '../../src/engine/engine';
import { connect } from './connection';
import { LARGE_RIDE } from './rides';

let loading: Promise<OpenRide> | null = null;

export function loadLargeRide(): Promise<OpenRide> {
  loading ??= load();
  return loading;
}

async function load() {
  const engine = await connect();
  const openRide = await engine.call('open', LARGE_RIDE);
  engine.close();
  return openRide;
}
