/** Writes .fit files in the same way as a Wahoo ELEMNT. */

import { crc16 } from '../core/crc';
import { numberType, TypeCode } from '../core/number-types';

const HEADER_SIZE = 14;
const TEXT_TYPE = 0x07;

interface FieldLayout {
  number: number;
  type: number;
  /** Size in bytes. */
  size: number;
  /**
   * Only for fields that are not part of the protocol: the index of the developer who defined them.
   */
  developer?: number;
}

type Layout = Record<string, FieldLayout>;
type Value = number | number[] | string;
type Values<T extends Layout> = Record<keyof T, Value>;

export function field(number: number, type: keyof typeof TypeCode, count = 1): FieldLayout {
  const typeCode = TypeCode[type];
  return { number, type: typeCode, size: numberType(typeCode)!.size * count };
}

export function textField(number: number, size: number): FieldLayout {
  return { number, type: TEXT_TYPE, size };
}

export function developerField(
  developer: number,
  number: number,
  type: keyof typeof TypeCode,
): FieldLayout {
  return { ...field(number, type), developer };
}

export class FitEncoder {
  private bytes = new Uint8Array(1 << 20);
  private view = new DataView(this.bytes.buffer);
  private length = HEADER_SIZE;
  private lastMessageType: number | null = null;
  private lastLayout: Layout | null = null;

  /** Writes a message, and a definition before it if the last message had another layout. */
  write<T extends Layout>(messageType: number, layout: T, values: Values<T>) {
    this.makeSpace(2048);
    if (messageType !== this.lastMessageType || layout !== this.lastLayout) {
      this.writeDefinition(messageType, layout);
      this.lastMessageType = messageType;
      this.lastLayout = layout;
    }
    const dataHeader = 0;
    this.writeBytes(dataHeader);
    for (const name in layout) this.writeValue(layout[name], values[name]);
  }

  /** Adds the header and the checksums. */
  finish(): Uint8Array {
    const { bytes, view, length } = this;
    bytes.set([HEADER_SIZE, 0x20, 0xeb, 0x07]);
    view.setUint32(4, length - HEADER_SIZE, true);
    bytes.set(new TextEncoder().encode('.FIT'), 8);
    view.setUint16(12, crc16(bytes, 0, 12), true);
    view.setUint16(length, crc16(bytes, 0, length), true);
    return bytes.slice(0, length + 2);
  }

  private writeDefinition(messageType: number, layout: Layout) {
    const fields = Object.values(layout);
    const standard = fields.filter(({ developer }) => developer === undefined);
    const custom = fields.filter(({ developer }) => developer !== undefined);
    const hasCustomFields = custom.length > 0;
    const isBigEndian = 1;
    this.writeBytes(hasCustomFields ? 0x60 : 0x40, 0, isBigEndian);
    this.writeBytes(messageType >> 8, messageType & 0xff);
    this.writeBytes(standard.length);
    for (const { number, size, type } of standard) this.writeBytes(number, size, type);
    if (!hasCustomFields) return;
    this.writeBytes(custom.length);
    for (const { number, size, developer } of custom) this.writeBytes(number, size, developer!);
  }

  private writeValue({ type, size }: FieldLayout, value: Value) {
    if (typeof value === 'string') {
      this.bytes.set(new TextEncoder().encode(value).subarray(0, size), this.length);
    } else {
      const { write, size: numberSize } = numberType(type)!;
      const numbers = Array.isArray(value) ? value : [value];
      numbers.forEach((item, i) => write(this.view, this.length + i * numberSize, item, false));
    }
    this.length += size;
  }

  private writeBytes(...values: number[]) {
    this.bytes.set(values, this.length);
    this.length += values.length;
  }

  private makeSpace(size: number) {
    if (this.length + size < this.bytes.length) return;
    const larger = new Uint8Array(this.bytes.length * 2);
    larger.set(this.bytes);
    this.bytes = larger;
    this.view = new DataView(larger.buffer);
  }
}
