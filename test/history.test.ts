import { signal } from '@preact/signals';
import { expect, test } from 'vitest';
import { History } from '../src/ui/history';

test('undo goes back step by step, and redo forward again', () => {
  const value = signal('a');
  const history = new History(value);
  expect(history.canUndo.value).toBe(false);

  history.commit('b');
  history.commit('c');
  history.undo();
  expect(value.value).toBe('b');
  history.undo();
  expect(value.value).toBe('a');
  expect(history.canUndo.value).toBe(false);

  history.redo();
  expect(value.value).toBe('b');
  history.commit('d');
  expect(history.canRedo.value).toBe(false);
  history.undo();
  expect(value.value).toBe('b');
});

test('steps in between can be left out', () => {
  const value = signal(1);
  const history = new History(value);
  value.value = 2;
  value.value = 3;
  history.commit(4, 1);
  history.undo();
  expect(value.value).toBe(1);
});
