/** The smallest possible .zip: one file, not compressed. */

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipOf(name: string, data: Uint8Array, when = new Date()): Uint8Array<ArrayBuffer> {
  const file = new TextEncoder().encode(name), crc = crc32(data);
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const out = new Uint8Array(30 + file.length + data.length + 46 + file.length + 22), v = new DataView(out.buffer);
  /** The part that the local and the central header share. Bit 11 marks the name as UTF-8. */
  const common = (at: number) => {
    v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 4, 0, true);
    v.setUint16(at + 6, time, true); v.setUint16(at + 8, date, true); v.setUint32(at + 10, crc, true);
    v.setUint32(at + 14, data.length, true); v.setUint32(at + 18, data.length, true); v.setUint16(at + 22, file.length, true);
  };
  v.setUint32(0, 0x04034b50, true);
  common(4);
  out.set(file, 30);
  out.set(data, 30 + file.length);
  const central = 30 + file.length + data.length;
  v.setUint32(central, 0x02014b50, true);
  v.setUint16(central + 4, 20, true);
  common(central + 6);
  out.set(file, central + 46);
  const end = central + 46 + file.length;
  v.setUint32(end, 0x06054b50, true);
  v.setUint16(end + 8, 1, true); v.setUint16(end + 10, 1, true);
  v.setUint32(end + 12, end - central, true); v.setUint32(end + 16, central, true);
  return out;
}
