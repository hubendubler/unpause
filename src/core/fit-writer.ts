/** Writes changed copies of .fit files. */

import { crc16 } from './crc';
import type { Definition, FitFile, Message } from './fit-file';

/** A new message, placed in front of message number `before` of the original file. */
export interface Insertion {
  before: number;
  message: Message;
}

/** The changes to make in a copy of a file. Messages are given by their number in the original file. */
export interface Edits {
  removed: Set<number>;
  replaced: Map<number, Message>;
  inserted: Insertion[];
  /** The definition for a copied message. A different one turns a record into a paused record or the other way round. */
  definitionFor(message: number): Definition;
  /** Called after a message was copied to `offset` in `view`, to change single values in the copy. */
  adjust(message: number, view: DataView, offset: number): void;
}

/** Copies the file message by message and applies the edits. Messages without edits are copied byte for byte. */
export function writeFit(file: FitFile, edits: Edits): Uint8Array {
  const writer = new MessageWriter(file);
  const insertions = groupByPosition(edits.inserted);

  for (let i = 0; i < file.messageCount; i++) {
    insertions.get(i)?.forEach(message => writer.write(message.definition, message.bytes));

    if (file.isDefinition(i)) {
      writer.announce(file.definitionOf(i));
    } else if (edits.removed.has(i)) {
      writer.skip();
    } else if (edits.replaced.has(i)) {
      const message = edits.replaced.get(i)!;
      writer.write(message.definition, message.bytes);
    } else {
      const start = file.offsetOf(i);
      const original = file.bytes.subarray(start, start + file.definitionOf(i).messageSize);
      const offset = writer.write(edits.definitionFor(i), original);
      edits.adjust(i, writer.view, offset);
    }
  }

  insertions
    .get(file.messageCount)
    ?.forEach(message => writer.write(message.definition, message.bytes));
  return writer.finish();
}

function groupByPosition(insertions: Insertion[]): Map<number, Message[]> {
  const groups = new Map<number, Message[]>();
  for (const { before, message } of insertions) {
    groups.set(before, [...(groups.get(before) ?? []), message]);
  }
  return groups;
}

/** Appends messages to a growing buffer and writes the definitions they need. */
class MessageWriter {
  view: DataView;
  private bytes: Uint8Array;
  private length = 0;
  /** The definition that each local number currently stands for. */
  private readonly active: Definition[] = [];
  /**
   * The latest definition of the original file. It is written together with the next message,
   * because an edit may have given that message another definition.
   */
  private announced: Definition | null = null;
  private hasSkipped = false;

  constructor(private readonly original: FitFile) {
    this.bytes = new Uint8Array(original.bytes.length + 4096);
    this.view = new DataView(this.bytes.buffer);
    this.append(original.bytes.subarray(0, original.headerSize));
  }

  announce(definition: Definition) {
    this.writeUnused();
    this.announced = definition;
    this.hasSkipped = false;
  }

  /** Leaves out a message of the original file. */
  skip() {
    this.hasSkipped = true;
  }

  /** Returns the offset at which the message starts. */
  write(definition: Definition, bytes: Uint8Array): number {
    if (this.announced) {
      const isReplaced = this.announced.localNumber === definition.localNumber;
      this.writeDefinition(isReplaced ? definition : this.announced);
      this.announced = null;
    }
    if (this.active[definition.localNumber] !== definition) this.writeDefinition(definition);
    return this.append(bytes);
  }

  finish(): Uint8Array {
    this.writeUnused();
    const { headerSize, bytes: original } = this.original;
    this.view.setUint32(4, this.length - headerSize, true);
    const headerHasChecksum = headerSize >= 14 && (original[12] !== 0 || original[13] !== 0);
    if (headerHasChecksum) this.view.setUint16(12, crc16(this.bytes, 0, 12), true);

    const end = this.length;
    this.append(new Uint8Array(2));
    this.view.setUint16(end, crc16(this.bytes, 0, end), true);
    return this.bytes.slice(0, this.length);
  }

  /** Writes a definition that no message uses, as in the original. If its messages were all left out, it is left out too. */
  private writeUnused() {
    if (this.announced && !this.hasSkipped) this.writeDefinition(this.announced);
    this.announced = null;
  }

  private writeDefinition(definition: Definition) {
    this.append(definition.bytes);
    this.active[definition.localNumber] = definition;
  }

  private append(bytes: Uint8Array): number {
    const offset = this.length;
    if (offset + bytes.length > this.bytes.length) this.grow(offset + bytes.length);
    this.bytes.set(bytes, offset);
    this.length += bytes.length;
    return offset;
  }

  private grow(needed: number) {
    const larger = new Uint8Array(Math.ceil(needed * 1.25));
    larger.set(this.bytes);
    this.bytes = larger;
    this.view = new DataView(larger.buffer);
  }
}
