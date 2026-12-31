/**
 * Reads .fit files.
 *
 * A .fit file is a sequence of messages. A definition message describes a layout: the fields of a
 * message, their sizes and their types. The data messages after it contain the values.
 */

import { crc16 } from './crc';
import { type NumberType, numberType, TypeCode } from './number-types';

/** Message types of the FIT protocol that this app uses. */
export const MessageType = {
  fileId: 0,
  heartRateZone: 8,
  powerZone: 9,
  session: 18,
  lap: 19,
  record: 20,
  event: 21,
  deviceInfo: 23,
  activity: 34,
  fieldDescription: 206,
  /**
   * Not part of the protocol. A Wahoo writes this instead of a record while the timer is stopped.
   */
  pausedRecord: 65280,
} as const;

/** The timestamp has the same field number in all messages. */
export const TIMESTAMP = 253;

/** 1989-12-31T00:00:00Z as Unix time. FIT files count seconds from here. */
export const FIT_EPOCH = 631065600;

export type FitProblem = 'not-fit' | 'damaged' | 'chained' | 'unsupported' | 'no-ride';

export class FitError extends Error {
  constructor(
    readonly problem: FitProblem,
    detail = '',
  ) {
    super(detail || problem);
    this.name = 'FitError';
  }
}

// Bits in the first byte of a message.
const HAS_COMPRESSED_TIMESTAMP = 0x80;
const IS_DEFINITION = 0x40;
const HAS_DEVELOPER_FIELDS = 0x20;
const LOCAL_NUMBER = 0x0f;

export interface Field {
  /** Position in the message in bytes, counted from the header byte. */
  offset: number;
  size: number;
  typeCode: number;
}

/** Developer fields are numbered per developer, so the key contains both numbers. */
const developerKey = (developer: number, fieldNumber: number) =>
  ((developer + 1) << 8) | fieldNumber;

/** The layout of a group of messages. */
export class Definition {
  /**
   * Data messages refer to their definition by this number, from 0 to 15. It can be reused later in
   * the file.
   */
  readonly localNumber: number;
  readonly littleEndian: boolean;
  readonly messageType: number;
  /** Size of a data message in bytes, including its header byte. */
  readonly messageSize: number;
  private readonly fields = new Map<number, Field>();

  constructor(
    readonly bytes: Uint8Array,
    readonly id: number,
  ) {
    this.localNumber = bytes[0] & LOCAL_NUMBER;
    this.littleEndian = bytes[2] === 0;
    this.messageType = this.littleEndian ? bytes[3] | (bytes[4] << 8) : (bytes[3] << 8) | bytes[4];

    let offset = 1;
    const addField = (key: number, size: number, typeCode: number) => {
      this.fields.set(key, { offset, size, typeCode });
      offset += size;
    };

    const fieldCount = bytes[5];
    for (let i = 0; i < fieldCount; i++) {
      const [fieldNumber, size, typeCode] = bytes.subarray(6 + 3 * i);
      addField(fieldNumber, size, typeCode);
    }
    if (bytes[0] & HAS_DEVELOPER_FIELDS) {
      const start = 6 + 3 * fieldCount;
      for (let i = 0; i < bytes[start]; i++) {
        const [fieldNumber, size, developer] = bytes.subarray(start + 1 + 3 * i);
        // The type is only given in another message. The fields that this app reads have two bytes.
        const typeCode = size === 2 ? TypeCode.uint16 : TypeCode.byte;
        addField(developerKey(developer, fieldNumber), size, typeCode);
      }
    }
    this.messageSize = offset;
  }

  field(fieldNumber: number): Field | undefined {
    return this.fields.get(fieldNumber);
  }

  developerField(developer: number, fieldNumber: number): Field | undefined {
    return this.fields.get(developerKey(developer, fieldNumber));
  }

  /** Checks that the fields which both definitions have are stored in the same way. */
  isCompatibleWith(other: Definition): boolean {
    return [...this.fields].every(([key, { size, typeCode }]) => {
      const otherField = other.fields.get(key);
      return !otherField || (otherField.size === size && otherField.typeCode === typeCode);
    });
  }
}

/** Where each message starts and which definition it uses, in file order. */
class MessageIndex {
  count = 0;
  offsets: Uint32Array;
  definitionIds: Uint16Array;
  definitionFlags: Uint8Array;

  constructor(capacity: number) {
    this.offsets = new Uint32Array(capacity);
    this.definitionIds = new Uint16Array(capacity);
    this.definitionFlags = new Uint8Array(capacity);
  }

  add(offset: number, definition: Definition, isDefinition: boolean) {
    if (this.count === this.offsets.length) this.grow();
    this.offsets[this.count] = offset;
    this.definitionIds[this.count] = definition.id;
    this.definitionFlags[this.count] = isDefinition ? 1 : 0;
    this.count++;
  }

  private grow() {
    const larger = new MessageIndex(this.offsets.length * 2);
    larger.offsets.set(this.offsets);
    larger.definitionIds.set(this.definitionIds);
    larger.definitionFlags.set(this.definitionFlags);
    this.offsets = larger.offsets;
    this.definitionIds = larger.definitionIds;
    this.definitionFlags = larger.definitionFlags;
  }
}

export class FitFile {
  readonly view: DataView;
  readonly headerSize: number;
  /** All different definitions in the file. */
  readonly definitions: Definition[] = [];
  private readonly definitionsByContent = new Map<string, Definition>();
  private readonly index: MessageIndex;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.headerSize = bytes[0];
    const end = checkFile(bytes, this.view);
    this.index = this.indexMessages(end);
  }

  get messageCount(): number {
    return this.index.count;
  }

  offsetOf(message: number): number {
    return this.index.offsets[message];
  }

  definitionOf(message: number): Definition {
    return this.definitions[this.index.definitionIds[message]];
  }

  isDefinition(message: number): boolean {
    return this.index.definitionFlags[message] === 1;
  }

  /** Finds all data messages of the given types and returns their numbers. */
  find(...types: number[]): number[] {
    const isWanted = this.definitions.map(definition => types.includes(definition.messageType));
    const found: number[] = [];
    for (let i = 0; i < this.messageCount; i++) {
      if (!this.isDefinition(i) && isWanted[this.index.definitionIds[i]]) found.push(i);
    }
    return found;
  }

  message(message: number): Message {
    const definition = this.definitionOf(message);
    const offset = this.offsetOf(message);
    return new Message(definition, this.bytes.slice(offset, offset + definition.messageSize));
  }

  /** Returns the same layout for another message type. */
  withMessageType(definition: Definition, messageType: number): Definition {
    const bytes = definition.bytes.slice();
    bytes[3] = definition.littleEndian ? messageType & 0xff : messageType >> 8;
    bytes[4] = definition.littleEndian ? messageType >> 8 : messageType & 0xff;
    return this.definitionFor(bytes);
  }

  /**
   * Stores the position and the definition of every message. The messages have different sizes and
   * there is no table of contents, so this has to read the header of each message.
   */
  private indexMessages(end: number): MessageIndex {
    const expectedCount = Math.ceil(this.bytes.length / 32);
    const index = new MessageIndex(expectedCount);
    const currentDefinitions: Definition[] = [];
    let offset = this.headerSize;

    while (offset < end) {
      const header = this.bytes[offset];
      const localNumber = header & LOCAL_NUMBER;
      if (header & HAS_COMPRESSED_TIMESTAMP) {
        throw new FitError('unsupported', 'compressed timestamps');
      }

      if (header & IS_DEFINITION) {
        const definition = this.readDefinition(offset);
        currentDefinitions[localNumber] = definition;
        index.add(offset, definition, true);
        offset += definition.bytes.length;
      } else {
        const definition = currentDefinitions[localNumber];
        if (!definition) throw new FitError('damaged', 'data without a definition');
        index.add(offset, definition, false);
        offset += definition.messageSize;
      }
    }

    if (offset !== end) throw new FitError('damaged', 'the last message is cut off');
    return index;
  }

  private readDefinition(offset: number): Definition {
    const fieldCount = this.bytes[offset + 5];
    let end = offset + 6 + 3 * fieldCount;
    if (this.bytes[offset] & HAS_DEVELOPER_FIELDS) {
      const developerFieldCount = this.bytes[end];
      end += 1 + 3 * developerFieldCount;
    }
    return this.definitionFor(this.bytes.subarray(offset, end));
  }

  /** Files repeat the same definitions many times. Equal ones share one object. */
  private definitionFor(bytes: Uint8Array): Definition {
    const content = String.fromCharCode(...bytes);
    let definition = this.definitionsByContent.get(content);
    if (!definition) {
      if (this.definitions.length > 0xffff) throw new FitError('unsupported', 'too many layouts');
      definition = new Definition(bytes.slice(), this.definitions.length);
      this.definitions.push(definition);
      this.definitionsByContent.set(content, definition);
    }
    return definition;
  }
}

/** Checks signature, length and checksum. Returns the position after the last message. */
function checkFile(bytes: Uint8Array, view: DataView): number {
  const signature = String.fromCharCode(...bytes.subarray(8, 12));
  if (bytes.length < 14 || signature !== '.FIT') throw new FitError('not-fit');

  const headerSize = bytes[0];
  const end = headerSize + view.getUint32(4, true);
  const endOfChecksum = end + 2;
  if (endOfChecksum > bytes.length) throw new FitError('damaged');
  // The checksum of a file together with its own checksum is zero.
  if (crc16(bytes, 0, endOfChecksum) !== 0) throw new FitError('damaged');
  if (endOfChecksum < bytes.length) throw new FitError('chained');
  return end;
}

/** An editable copy of one data message. */
export class Message {
  private readonly view: DataView;

  constructor(
    readonly definition: Definition,
    readonly bytes: Uint8Array,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Returns null if the message has no such field or no value in it. */
  get(fieldNumber: number): number | null {
    const field = this.definition.field(fieldNumber);
    return field ? this.read(field.offset, numberType(field.typeCode)) : null;
  }

  set(fieldNumber: number, value: number): void {
    const field = this.definition.field(fieldNumber)!;
    numberType(field.typeCode)?.write(this.view, field.offset, value, this.definition.littleEndian);
  }

  /** Reads a field that holds several numbers. */
  getList(fieldNumber: number): (number | null)[] | null {
    const field = this.definition.field(fieldNumber);
    const type = field && numberType(field.typeCode);
    if (!field || !type) return null;
    return Array.from({ length: field.size / type.size }, (_, i) =>
      this.read(field.offset + i * type.size, type),
    );
  }

  setList(fieldNumber: number, values: number[]): void {
    const field = this.definition.field(fieldNumber)!;
    const type = numberType(field.typeCode)!;
    values.forEach((value, i) =>
      type.write(this.view, field.offset + i * type.size, value, this.definition.littleEndian),
    );
  }

  getText(fieldNumber: number): string {
    const field = this.definition.field(fieldNumber);
    if (!field) return '';
    const bytes = this.bytes.subarray(field.offset, field.offset + field.size);
    const end = bytes.indexOf(0);
    return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
  }

  private read(offset: number, type: NumberType | undefined): number | null {
    if (!type) return null;
    const value = type.read(this.view, offset, this.definition.littleEndian);
    return value === type.invalid ? null : value;
  }
}
