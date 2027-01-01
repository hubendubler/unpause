/** The messages with which the page calls the methods of an example engine in a worker. */

import type { ExampleEngine } from './example-engine';

export type Method = keyof ExampleEngine;
export type Input<Name extends Method> = Parameters<ExampleEngine[Name]>;
export type Output<Name extends Method> = ReturnType<ExampleEngine[Name]>;

export interface Call<Name extends Method> {
  name: Name;
  input: Input<Name>;
}

export function answer<Name extends Method>(
  engine: ExampleEngine,
  { name, input }: Call<Name>,
): Output<Name> {
  const method = engine[name] as (...input: Input<Name>) => Output<Name>;
  return method.apply(engine, input);
}
