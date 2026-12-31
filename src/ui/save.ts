/** Saves the repaired file: with the share sheet on phones, as a download elsewhere. */

import { signal } from '@preact/signals';
import type { Repaired } from '../core/repair';
import { engine } from '../engine/client';
import { type EditablePause, pauses, ride } from './store';

export interface Saved {
  name: string;
  how: 'file' | 'shared';
}

export const saving = signal(false);
export const saved = signal<Saved | null>(null);
export const saveProblem = signal<string | null>(null);

let prepared: { pauses: EditablePause[]; file: Promise<Repaired> } | null = null;

/**
 * Creates the file for the current pauses, unless that has been done already. The page calls this
 * shortly after each edit, so the file is usually ready before the rider saves it.
 */
export function prepareFile(): Promise<Repaired> {
  if (prepared?.pauses !== pauses.value) {
    const file = engine.save(pauses.value);
    file.catch(() => {
      prepared = null;
    });
    prepared = { pauses: pauses.value, file };
  }
  return prepared.file;
}

export async function save(): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  saveProblem.value = null;
  try {
    const { bytes } = await prepareFile();
    const file = new File([bytes as Uint8Array<ArrayBuffer>], outputName(), {
      type: 'application/octet-stream',
    });
    const how = await shareOrDownload(file);
    if (how) saved.value = { name: file.name, how };
  } catch (error) {
    saveProblem.value = `The file could not be saved (${(error as Error).message}).`;
  } finally {
    saving.value = false;
  }
}

/** Name of the repaired file. */
export function outputName(): string {
  const original = ride.value?.name ?? 'ride.fit';
  return `${original.replace(/\.fit$/i, '').replace(/-repaired$/, '')}-repaired.fit`;
}

/** Returns null if the rider has closed the share sheet without choosing anything. */
async function shareOrDownload(file: File): Promise<Saved['how'] | null> {
  const isPhone = matchMedia('(pointer: coarse)').matches;
  if (isPhone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return null;
      // Sharing did not work, so the file is downloaded instead.
    }
  }
  download(file);
  return 'file';
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
