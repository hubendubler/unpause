/**
 * Byte-level reader and writer for .fit files.
 *
 * Every message is kept exactly as stored, so whatever an edit does not touch comes out byte for byte.
 * General FIT libraries cannot do this job: they refuse to write Wahoo's own message types.
 */

export const RECORD = 20;
export const PAUSED_RECORD = 65280; // Wahoo: same layout as RECORD, written while the timer is stopped
export const FILE_ID = 0, HR_ZONE = 8, POWER_ZONE = 9, SESSION = 18, LAP = 19, EVENT = 21, DEVICE_INFO = 23;
export const ACTIVITY = 34, FIELD_DESCRIPTION = 206;
export const TIMESTAMP = 253;
export const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in unix seconds

export type FitProblem = 'not-fit' | 'damaged' | 'chained' | 'unsupported' | 'no-ride';

export class FitError extends Error {
  constructor(readonly problem: FitProblem, detail = '') {
    super(detail || problem);
    this.name = 'FitError';
  }
}

const CRC_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    table[i] = c;
  }
  return table;
})();

export function crc16(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
  return crc;
}

export interface Field {
  /** Byte position inside the message, header byte included. */
  at: number;
  size: number;
  base: number;
}

const devKey = (dev: number, num: number) => ((dev + 1) << 8) | num;

/** The layout of a message type. `raw` is the definition message as stored. */
export class Definition {
  readonly local: number;
  readonly little: boolean;
  readonly number: number;
  readonly size: number;
  private readonly fields = new Map<number, Field>();

  constructor(readonly raw: Uint8Array, readonly id: number) {
    this.local = raw[0] & 15;
    this.little = raw[2] === 0;
    this.number = this.little ? raw[3] | (raw[4] << 8) : (raw[3] << 8) | raw[4];
    let at = 1;
    const count = raw[5];
    for (let i = 0; i < count; i++) {
      const p = 6 + 3 * i;
      this.fields.set(raw[p], { at, size: raw[p + 1], base: raw[p + 2] });
      at += raw[p + 1];
    }
    if (raw[0] & 0x20) {
      const p0 = 6 + 3 * count;
      for (let i = 0; i < raw[p0]; i++) {
        const p = p0 + 1 + 3 * i;
        this.fields.set(devKey(raw[p + 2], raw[p]), { at, size: raw[p + 1], base: raw[p + 1] === 2 ? 0x84 : 0x0d });
        at += raw[p + 1];
      }
    }
    this.size = at;
  }

  /** Whether the fields both layouts have are stored in the same way. */
  agrees(other: Definition): boolean {
    for (const [key, f] of this.fields) {
      const o = other.fields.get(key);
      if (o && (o.size !== f.size || o.base !== f.base)) return false;
    }
    return true;
  }

  field(num: number, dev = -1): Field | undefined {
    return this.fields.get(dev < 0 ? num : devKey(dev, num));
  }
}

export type Value = number | null;

function readNumber(view: DataView, at: number, base: number, little: boolean): Value {
  let v: number;
  switch (base) {
    case 0x00: case 0x02: case 0x0d: v = view.getUint8(at); return v === 0xff ? null : v;
    case 0x0a: v = view.getUint8(at); return v === 0 ? null : v;
    case 0x01: v = view.getInt8(at); return v === 0x7f ? null : v;
    case 0x83: v = view.getInt16(at, little); return v === 0x7fff ? null : v;
    case 0x84: v = view.getUint16(at, little); return v === 0xffff ? null : v;
    case 0x8b: v = view.getUint16(at, little); return v === 0 ? null : v;
    case 0x85: v = view.getInt32(at, little); return v === 0x7fffffff ? null : v;
    case 0x86: v = view.getUint32(at, little); return v === 0xffffffff ? null : v;
    case 0x8c: v = view.getUint32(at, little); return v === 0 ? null : v;
    default: return null;
  }
}

function writeNumber(view: DataView, at: number, base: number, little: boolean, value: number): void {
  switch (base) {
    case 0x00: case 0x02: case 0x0a: case 0x0d: view.setUint8(at, value); break;
    case 0x01: view.setInt8(at, value); break;
    case 0x83: view.setInt16(at, value, little); break;
    case 0x84: case 0x8b: view.setUint16(at, value, little); break;
    case 0x85: view.setInt32(at, value, little); break;
    case 0x86: case 0x8c: view.setUint32(at, value, little); break;
  }
}

const WIDTH: Record<number, number> = { 0x83: 2, 0x84: 2, 0x8b: 2, 0x85: 4, 0x86: 4, 0x8c: 4, 0x88: 4, 0x89: 8, 0x8e: 8, 0x8f: 8, 0x90: 8 };
const widthOf = (base: number) => WIDTH[base] ?? 1;

export class FitFile {
  readonly view: DataView;
  readonly headerSize: number;
  readonly end: number;
  /** Messages in file order: byte position, definition id, and whether it is a definition message itself. */
  readonly at: Uint32Array;
  readonly def: Uint16Array;
  readonly isDef: Uint8Array;
  readonly count: number;
  readonly defs: Definition[] = [];

  private readonly byRaw = new Map<string, Definition>();
  private readonly variants = new Map<number, Definition>();

  constructor(readonly bytes: Uint8Array) {
    const b = bytes;
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.length < 14 || b[8] !== 0x2e || b[9] !== 0x46 || b[10] !== 0x49 || b[11] !== 0x54) throw new FitError('not-fit');
    this.headerSize = b[0];
    this.end = this.headerSize + this.view.getUint32(4, true);
    if (this.end + 2 > b.length || crc16(b, 0, this.end + 2) !== 0) throw new FitError('damaged');
    if (this.end + 2 !== b.length) throw new FitError('chained');

    let room = Math.max(1024, b.length >> 5);
    let at = new Uint32Array(room), def = new Uint16Array(room), isDef = new Uint8Array(room);
    const local: (Definition | undefined)[] = [];
    let n = 0, p = this.headerSize;
    while (p < this.end) {
      if (n === room) {
        room *= 2;
        const at2 = new Uint32Array(room), def2 = new Uint16Array(room), isDef2 = new Uint8Array(room);
        at2.set(at); def2.set(def); isDef2.set(isDef);
        at = at2; def = def2; isDef = isDef2;
      }
      const head = b[p];
      at[n] = p;
      if (head & 0x80) throw new FitError('unsupported', 'compressed timestamps');
      if (head & 0x40) {
        let stop = p + 6 + 3 * b[p + 5];
        if (head & 0x20) stop += 1 + 3 * b[stop];
        const d = this.intern(b.subarray(p, stop));
        local[head & 15] = d;
        def[n] = d.id;
        isDef[n] = 1;
        p = stop;
      } else {
        const d = local[head & 15];
        if (!d) throw new FitError('damaged', 'data without a definition');
        def[n] = d.id;
        p += d.size;
      }
      n++;
    }
    if (p !== this.end) throw new FitError('damaged', 'the last message is cut off');
    this.at = at; this.def = def; this.isDef = isDef; this.count = n;
  }

  private intern(raw: Uint8Array): Definition {
    let key = '';
    for (let i = 0; i < raw.length; i++) key += String.fromCharCode(raw[i]);
    let d = this.byRaw.get(key);
    if (!d) {
      if (this.defs.length > 0xffff) throw new FitError('unsupported', 'too many layouts');
      d = new Definition(raw.slice(), this.defs.length);
      this.defs.push(d);
      this.byRaw.set(key, d);
    }
    return d;
  }

  /** The same layout under another message number. */
  renumbered(d: Definition, number: number): Definition {
    const key = d.id * 0x10000 + number;
    let v = this.variants.get(key);
    if (!v) {
      const raw = d.raw.slice();
      raw[3] = d.little ? number & 0xff : number >> 8;
      raw[4] = d.little ? number >> 8 : number & 0xff;
      v = this.intern(raw);
      this.variants.set(key, v);
    }
    return v;
  }

  /** Indices of all data messages with one of these numbers. */
  find(...numbers: number[]): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.count; i++) if (!this.isDef[i] && numbers.includes(this.defs[this.def[i]].number)) out.push(i);
    return out;
  }

  message(i: number): Message {
    const d = this.defs[this.def[i]];
    return new Message(d, this.bytes.slice(this.at[i], this.at[i] + d.size), i);
  }
}

/** An editable copy of one message. */
export class Message {
  private readonly view: DataView;
  changed = false;

  constructor(readonly definition: Definition, readonly raw: Uint8Array, readonly index: number) {
    this.view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  }

  has(num: number): boolean {
    return this.definition.field(num) !== undefined;
  }

  get(num: number): Value {
    const f = this.definition.field(num);
    return f ? readNumber(this.view, f.at, f.base, this.definition.little) : null;
  }

  list(num: number): Value[] | null {
    const f = this.definition.field(num);
    if (!f) return null;
    const w = widthOf(f.base), out: Value[] = [];
    for (let i = 0; i < f.size; i += w) out.push(readNumber(this.view, f.at + i, f.base, this.definition.little));
    return out;
  }

  text(num: number): string {
    const f = this.definition.field(num);
    if (!f) return '';
    let end = f.at;
    while (end < f.at + f.size && this.raw[end]) end++;
    return new TextDecoder().decode(this.raw.subarray(f.at, end));
  }

  set(num: number, value: number): void {
    const f = this.definition.field(num)!;
    writeNumber(this.view, f.at, f.base, this.definition.little, value);
    this.changed = true;
  }

  setList(num: number, values: number[]): void {
    const f = this.definition.field(num)!, w = widthOf(f.base);
    values.forEach((v, i) => writeNumber(this.view, f.at + i * w, f.base, this.definition.little, v));
    this.changed = true;
  }
}

/** A message that is added to the file, placed directly before message `before`. */
export interface Inserted {
  before: number;
  message: Message;
}

export interface Edits {
  /** Messages to leave out. */
  dropped: Set<number>;
  /** Replacement bytes for single messages. */
  patched: Map<number, Message>;
  inserted: Inserted[];
  /** Another layout for a message (used to switch between RECORD and PAUSED_RECORD). */
  layout(i: number): Definition;
  /** Writes changed values into the copy of message `i` that starts at `at`. */
  patch(i: number, view: DataView, at: number): void;
}

/** Writes the file with all edits applied. Without edits the result equals the input. */
export function write(file: FitFile, edits: Edits): Uint8Array {
  const { bytes, at, isDef, count, defs, def } = file;
  const inserted = [...edits.inserted].map((x, k) => ({ x, k })).sort((a, b) => a.x.before - b.x.before || a.k - b.k).map(e => e.x);
  let out = new Uint8Array(bytes.length + 4096), view = new DataView(out.buffer), p = file.headerSize;
  const active: (Definition | undefined)[] = [];

  const room = (n: number) => {
    if (p + n + 2 <= out.length) return;
    const bigger = new Uint8Array(Math.max(out.length * 1.25, p + n + 4096) | 0);
    bigger.set(out);
    out = bigger;
    view = new DataView(out.buffer);
  };
  const define = (d: Definition) => {
    room(d.raw.length);
    out.set(d.raw, p);
    p += d.raw.length;
    active[d.local] = d;
  };
  const data = (d: Definition, raw: Uint8Array) => {
    if (active[d.local] !== d) define(d);
    room(raw.length);
    out.set(raw, p);
    p += raw.length;
  };

  let next = 0; // next insertion
  for (let i = 0; i <= count; i++) {
    for (; next < inserted.length && inserted[next].before === i; next++) data(inserted[next].message.definition, inserted[next].message.raw);
    if (i === count) break;
    if (isDef[i]) {
      // A definition follows the edits made to the messages it describes.
      let users = 0, first: Definition | null = null;
      for (let j = i + 1, k = next; j <= count; j++) {
        if (k < inserted.length && inserted[k].before === j) { users++; first = inserted[k].message.definition; break; }
        if (j === count || isDef[j]) break;
        users++;
        if (!edits.dropped.has(j)) { first = edits.layout(j); break; }
      }
      if (users && !first) continue;
      const own = defs[def[i]];
      define(first && first.local === own.local ? first : own);
      continue;
    }
    if (edits.dropped.has(i)) continue;
    const patched = edits.patched.get(i);
    if (patched) { data(patched.definition, patched.raw); continue; }
    const d = edits.layout(i);
    if (active[d.local] !== d) define(d);
    // Copy as many plain messages in one go as possible; rides are mostly long runs of them.
    let j = i + 1;
    while (j < count && !isDef[j] && edits.layout(j) === d && !edits.dropped.has(j) && !edits.patched.has(j)
      && !(next < inserted.length && inserted[next].before === j)) j++;
    const size = d.size * (j - i);
    room(size);
    out.set(bytes.subarray(at[i], at[i] + size), p);
    for (let k = i; k < j; k++, p += d.size) edits.patch(k, view, p);
    i = j - 1;
  }

  out.set(bytes.subarray(0, file.headerSize));
  view.setUint32(4, p - file.headerSize, true);
  if (file.headerSize >= 14 && (bytes[12] || bytes[13])) view.setUint16(12, crc16(out, 0, 12), true);
  view.setUint16(p, crc16(out, 0, p), true);
  return out.slice(0, p + 2);
}
