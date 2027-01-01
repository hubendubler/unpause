/**
 * Finds the buffers of all typed arrays in an object, so that they can be transferred to another
 * thread.
 */
export function findBuffers(value: unknown): ArrayBuffer[] {
  if (ArrayBuffer.isView(value)) return [value.buffer as ArrayBuffer];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(child => findBuffers(child));
}
