/** Ways to open a file: with a file dialog, or by dropping it on the page. */

import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { openFile } from '../opening';

const input = document.createElement('input');
input.type = 'file';
// iPhones do not know .fit files and would grey them out, so all files can be chosen there.
const isPhone = matchMedia('(pointer: coarse)').matches;
if (!isPhone) input.accept = '.fit';
input.addEventListener('change', () => {
  const file = input.files?.[0];
  if (file) void openFile(file);
  input.value = '';
});

export const chooseFile = () => input.click();

/** True while a file is dragged over the page. */
export const dropping = signal(false);

/** Opens files that are dropped anywhere on the page. */
export function useFileDrop() {
  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
    // The browser sends these events for every element that the pointer enters or leaves.
    let enteredElements = 0;
    const setEntered = (count: number) => {
      enteredElements = Math.max(0, count);
      dropping.value = enteredElements > 0;
    };

    addEventListener(
      'dragenter',
      event => {
        if (hasFiles(event)) setEntered(enteredElements + 1);
      },
      { signal },
    );
    addEventListener(
      'dragleave',
      event => {
        if (hasFiles(event)) setEntered(enteredElements - 1);
      },
      { signal },
    );
    addEventListener(
      'dragover',
      event => {
        // Without this, the browser does not allow dropping.
        if (hasFiles(event)) event.preventDefault();
      },
      { signal },
    );
    addEventListener(
      'drop',
      event => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setEntered(0);
        const files = [...event.dataTransfer!.files];
        const file = files.find(({ name }) => /\.fit$/i.test(name)) ?? files[0];
        if (file) void openFile(file);
      },
      { signal },
    );
    return () => listeners.abort();
  }, []);
}
