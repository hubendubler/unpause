/** Reads the first messages of a file, for the example with the train. */

import type { FitFile } from '../../src/core/fit-file';

export interface IndexedMessage {
  /** Position of the first byte. */
  offset: number;
  size: number;
  type: number;
  definitionId: number;
  isDefinition: boolean;
  /** Number of fields in the definition. */
  fieldCount: number;
}

export interface Beginning {
  /** The bytes of the file up to the end of these messages. */
  bytes: Uint8Array;
  messages: IndexedMessage[];
  /** The number of messages in the whole file. */
  messageCount: number;
}

const COUNT = 9;

export function readBeginning(file: FitFile): Beginning {
  const messages = Array.from({ length: COUNT }, (_, i): IndexedMessage => {
    const definition = file.definitionOf(i);
    const isDefinition = file.isDefinition(i);
    return {
      offset: file.offsetOf(i),
      size: isDefinition ? definition.bytes.length : definition.messageSize,
      type: definition.messageType,
      definitionId: definition.id,
      isDefinition,
      fieldCount: definition.bytes[5],
    };
  });
  return {
    bytes: file.bytes.slice(0, file.offsetOf(COUNT)),
    messages,
    messageCount: file.messageCount,
  };
}
