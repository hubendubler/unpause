import { useEffect } from 'preact/hooks';
import { redo, remove, undo } from '../edit';
import { leave } from '../opening';
import { interrupt } from '../presentation';
import { adding, opening, pickAt, ride, selected } from '../store';
import { Editor } from './editor';
import { dropping, useFileDrop } from './files';
import { Start } from './start';

export function App() {
  useFileDrop();
  useShortcuts();
  return (
    <div class={dropping.value ? 'page dropping' : 'page'} aria-busy={opening.value !== null}>
      {ride.value ? <Editor openRide={ride.value} onLeave={leave} /> : <Start />}
    </div>
  );
}

/** Keyboard shortcuts that work on the whole page. */
function useShortcuts() {
  useEffect(() => {
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, []);
}

function onKeyDown(event: KeyboardEvent) {
  const target = event.target as Element;
  const hasOwnShortcuts = target.closest?.('input[type=text], dialog');
  if (!ride.value || hasOwnShortcuts) return;

  const isUndoOrRedo = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z';
  if (isUndoOrRedo) {
    event.preventDefault();
    interrupt();
    if (event.shiftKey) redo();
    else undo();
  } else if (event.ctrlKey && event.key === 'y') {
    event.preventDefault();
    redo();
  } else if (event.key === 'Escape') {
    if (adding.value) adding.value = false;
    else pickAt(null);
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    if (!selected.value || !target.closest?.('.chart')) return;
    event.preventDefault();
    remove(selected.value);
  }
}
