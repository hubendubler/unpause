/** Hands the finished file to the rider: share sheet on phones, download elsewhere. */

import { signal } from '@preact/signals';
import type { Repaired } from '../core/repair';
import { engine } from '../engine/client';
import { type Piece, pauses, ride } from './store';

export type Saved = { name: string; how: 'file' | 'shared' };
export const saving = signal(false);
export const saved = signal<Saved | null>(null);
export const saveProblem = signal<string | null>(null);

let ready: { for: Piece[]; file: Promise<Repaired> } | null = null;
/** Repairs ahead of time, so that saving is instant. */
export function prepare(): Promise<Repaired> {
  if (ready?.for !== pauses.value) {
    const file = engine.save(pauses.value);
    file.catch(() => { ready = null; });
    ready = { for: pauses.value, file };
  }
  return ready.file;
}

/** What the repaired file is called. */
export const outputName = () => (ride.value?.name ?? 'ride.fit').replace(/\.fit$/i, '').replace(/-repaired$/, '') + '-repaired.fit';

const phone = () => matchMedia('(pointer: coarse)').matches;

export async function save(): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  saveProblem.value = null;
  const name = outputName();
  try {
    const { bytes } = await prepare(), file = new File([bytes as Uint8Array<ArrayBuffer>], name, { type: 'application/octet-stream' });
    if (phone() && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); saved.value = { name, how: 'shared' }; return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; } // otherwise fall back to a download
    }
    const url = URL.createObjectURL(file), a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    saved.value = { name, how: 'file' };
  } catch (e) {
    saveProblem.value = `The file could not be saved (${(e as { code?: string }).code ?? (e as Error).message}).`;
  } finally {
    saving.value = false;
  }
}
