import { crc32 } from 'node:zlib';
import { expect, test } from 'vitest';
import { zipOf } from '../src/ui/zip';

test('a zip with one file inside', () => {
  const data = Uint8Array.from({ length: 5000 }, (_, i) => i * 7), zip = zipOf('Tour über Müsli.fit', data), v = new DataView(zip.buffer), name = v.getUint16(26, true);
  expect(v.getUint32(0, true)).toBe(0x04034b50);
  expect(v.getUint32(14, true)).toBe(crc32(data));
  expect(new TextDecoder().decode(zip.subarray(30, 30 + name))).toBe('Tour über Müsli.fit');
  expect(zip.slice(30 + name, 30 + name + data.length)).toEqual(data);
  const end = zip.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  expect(v.getUint32(v.getUint32(end + 16, true), true)).toBe(0x02014b50);
});
