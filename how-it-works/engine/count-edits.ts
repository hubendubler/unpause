/** Counts what a repair does with the messages of a file, for the example with the desk. */

import type { FitFile } from '../../src/core/fit-file';
import type { Edits } from '../../src/core/fit-writer';

export interface EditCounts {
  unchanged: number;
  /** Messages with another type. Their counters are corrected, too. */
  retyped: number;
  /** Messages in which only the counters are corrected. */
  adjusted: number;
  replaced: number;
  removed: number;
  inserted: number;
}

export function countEdits(file: FitFile, edits: Edits): EditCounts {
  let retyped = 0;
  let adjusted = 0;
  for (let i = 0; i < file.messageCount; i++) {
    if (file.isDefinition(i) || edits.removed.has(i) || edits.replaced.has(i)) continue;
    if (edits.definitionFor(i) !== file.definitionOf(i)) retyped++;
    else if (isAdjusted(file, edits, i)) adjusted++;
  }

  const replaced = edits.replaced.size;
  const removed = edits.removed.size;
  return {
    unchanged: file.messageCount - retyped - adjusted - replaced - removed,
    retyped,
    adjusted,
    replaced,
    removed,
    inserted: edits.inserted.length,
  };
}

function isAdjusted(file: FitFile, edits: Edits, message: number): boolean {
  const original = file.message(message).bytes;
  const copy = original.slice();
  edits.adjust(message, new DataView(copy.buffer), 0);
  return copy.some((byte, i) => byte !== original[i]);
}
