import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { Editor } from './editor';
import { interrupt, leave, openFile } from './opening';
import { Start } from './start';
import { redo, remove, undo } from './edit';
import { adding, opening, pickAt, ride, selected } from './store';

export const dropping = signal(false);

const input = document.createElement('input');
input.type = 'file';
// iPhones grey out file types they do not know, so there every file can be picked.
if (!matchMedia('(pointer: coarse)').matches) input.accept = '.fit';
input.addEventListener('change', () => {
  const f = input.files?.[0];
  if (f) void openFile(f);
  input.value = '';
});
export const pickFile = () => input.click();

/** Files can be dropped anywhere. */
function useDrop() {
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const on: [string, (e: DragEvent) => void][] = [
      [
        'dragenter',
        e => {
          if (files(e)) {
            depth++;
            dropping.value = true;
          }
        },
      ],
      [
        'dragleave',
        e => {
          if (files(e) && --depth <= 0) {
            depth = 0;
            dropping.value = false;
          }
        },
      ],
      [
        'dragover',
        e => {
          if (files(e)) e.preventDefault();
        },
      ],
      [
        'drop',
        e => {
          if (!files(e)) return;
          e.preventDefault();
          depth = 0;
          dropping.value = false;
          const all = [...e.dataTransfer!.files],
            file = all.find(f => /\.fit$/i.test(f.name)) ?? all[0];
          if (file) void openFile(file);
        },
      ],
    ];
    for (const [type, f] of on) addEventListener(type, f as EventListener);
    return () => {
      for (const [type, f] of on) removeEventListener(type, f as EventListener);
    };
  }, []);
}

function useKeys() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!ride.value || (e.target as Element).closest?.('input[type=text], dialog')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        interrupt();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.ctrlKey && e.key === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Escape') {
        if (adding.value) adding.value = false;
        else pickAt(null);
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selected.value &&
        (e.target as Element).closest?.('.chart')
      ) {
        e.preventDefault();
        remove(selected.value);
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
}

export function App() {
  useDrop();
  useKeys();
  return (
    <div class={`page${dropping.value ? ' dropping' : ''}`} aria-busy={opening.value !== null}>
      {ride.value ? <Editor r={ride.value} onLeave={leave} /> : <Start />}
    </div>
  );
}
