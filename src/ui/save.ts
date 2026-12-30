/** Hands the finished file to the rider: share sheet on phones, download elsewhere. */

import { signal } from '@preact/signals';
import { zipOf } from './zip';
import type { Repaired } from '../core/repair';
import { engine } from '../engine/client';
import { type Piece, pauses, ride } from './store';

/** claude.ai shows the page in a frame that saves files through the viewer, and only common types: a .fit goes out as a .zip. */
interface Viewer { use(name: string): Promise<{ save(q: { filename: string; data: Blob }): Promise<unknown> } | null> }
const viewer = (globalThis as { claude?: Viewer }).claude;
export const hosted = typeof viewer?.use === 'function';
const downloads = hosted ? viewer!.use('downloads').catch(() => null) : null;

export type Saved = { name: string; how: 'file' | 'shared' | 'zip' };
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

export const outputName = () => (ride.value?.name ?? 'ride.fit').replace(/\.fit$/i, '').replace(/-repaired$/, '') + '-repaired.fit';

/** The name the rider will see. */
export const savedName = () => (hosted ? outputName().replace(/\.fit$/, '.zip') : outputName());

const phone = () => matchMedia('(pointer: coarse)').matches;

export async function save(): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  saveProblem.value = null;
  const name = outputName();
  try {
    const { bytes } = await prepare(), data = bytes as Uint8Array<ArrayBuffer>;
    if (hosted) {
      const d = await downloads;
      if (!d) { saveProblem.value = 'This view cannot save files. Sign in to Claude and open the page there.'; return; }
      const zip = savedName();
      await d.save({ filename: zip, data: new Blob([zipOf(name, data)], { type: 'application/zip' }) });
      saved.value = { name: zip, how: 'zip' };
      return;
    }
    const file = new File([data], name, { type: 'application/octet-stream' });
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
    const code = (e as { code?: string }).code;
    if (code === 'declined') return;
    saveProblem.value = code === 'rate_limited' ? 'A save dialog is still open. Close it and try again.'
      : code === 'host_unavailable' ? 'This app cannot save files. Open the page in a browser instead.'
      : `The file could not be saved (${code ?? (e as Error).message}).`;
  } finally {
    saving.value = false;
  }
}
