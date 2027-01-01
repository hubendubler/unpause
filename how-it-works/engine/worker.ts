import { findBuffers } from '../../src/engine/buffers';
import { answer, type Call, type Method } from './calls';
import { ExampleEngine } from './example-engine';

const engine = new ExampleEngine();

self.onmessage = ({ data }: MessageEvent<Call<Method>>) => {
  const output = answer(engine, data);
  postMessage(output, { transfer: findBuffers(output) });
};

postMessage('ready');
