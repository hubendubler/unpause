/** The passages of the code that the page quotes. The build script fills them in. */

/**
 * One line, or all lines from one to another. A line is given by a part of it, or as a whole if it
 * only consists of brackets.
 */
export type Passage = string | [from: string, to: string];

export interface Quote {
  file: string;
  /** In the order of the file. "…" stands for the lines between them. */
  passages: Passage[];
}

export const quotes: Record<string, Quote> = {
  'definition-for': {
    file: 'src/core/repair.ts',
    passages: [['    definitionFor(message) {', '    },']],
  },
  'with-message-type': {
    file: 'src/core/fit-file.ts',
    passages: [['/** Returns the same layout for another', '  }']],
  },
  'estimate-distance': {
    file: 'src/core/counters.ts',
    passages: [['/** Distance in cm. */', '}']],
  },
  'message-index': {
    file: 'src/core/fit-file.ts',
    passages: [
      ['let offset = this.headerSize;', 'const localNumber = header & LOCAL_NUMBER;'],
      ['if (header & IS_DEFINITION) {', 'const definition = currentDefinitions[localNumber];'],
      ['index.add(offset, definition, false);', '    }'],
    ],
  },
  samples: {
    file: 'src/core/samples.ts',
    passages: [
      ['/** One array per field.', 'cadence: Int32Array;'],
      ['  descent: Int32Array;', '}'],
    ],
  },
  'create-reader': {
    file: 'src/core/samples.ts',
    passages: [['function createReader(', '}']],
  },
  'read-columns': {
    file: 'src/core/samples.ts',
    passages: [['messages.forEach((message, i) => {', '  });']],
  },
  worker: {
    file: 'src/engine/worker.ts',
    passages: [['const engine = new Engine();', "respond({ type: 'ready' });"]],
  },
  'prefix-sums': {
    file: 'src/engine/prefix-sums.ts',
    passages: [
      ['export function prefixSums', '}'],
      ['/** The sum of the values', '}'],
    ],
  },
  'live-totals': {
    file: 'src/engine/live.ts',
    passages: [
      ['/** How much more or less each sample', '}'],
      ['/** How much a counter differs', '}'],
    ],
  },
  'create-levels': {
    file: 'src/engine/speed-curve.ts',
    passages: [
      ['function createLevels(', '}'],
      ['/** Replaces each pair', '}'],
    ],
  },
  'choose-level': {
    file: 'src/ui/curve.ts',
    passages: [
      ['/** A level is detailed enough', 'const MAX_DISTANCE'],
      ['function chooseLevel(', '}'],
    ],
  },
  'render-loop': {
    file: 'src/ui/render-loop.ts',
    passages: [
      ['const animations = new Set', 'let requestedFrame = 0;'],
      ['/**', '}'],
      ['function requestFrame()', '}'],
      ['function renderFrame(', '}'],
    ],
  },
  layer: {
    file: 'src/ui/layer.ts',
    passages: [
      ['/** A canvas in the background', 'private paintedVersion'],
      ['  /**', '}'],
    ],
  },
  signals: {
    file: 'src/ui/store.ts',
    passages: ['export const pauses = signal', ['/** Whether the pauses differ', ');']],
  },
  history: {
    file: 'src/ui/history.ts',
    passages: [
      ['/** Sets a new value.', '  }'],
      ['undo() {', '  }'],
    ],
  },
  'pause-drag': {
    file: 'src/ui/pause-drag.ts',
    passages: [
      'abstract class PauseDrag {',
      ['/** The list of pauses with the pointer', '  }'],
      '}',
      ['/** Moves one end of a pause. */', 'export class EdgeDrag'],
      ['protected pausesAt(time: number) {', '}'],
      ['/** Adds a pause between the place', 'export class NewPauseDrag'],
      ['protected pausesAt(time: number) {', '  }'],
      '}',
    ],
  },
  'write-fit': {
    file: 'src/core/fit-writer.ts',
    passages: [['for (let i = 0; i < file.messageCount; i++) {', '  }']],
  },
  'prepare-file': {
    file: 'src/ui/save.ts',
    passages: ['let prepared:', ['export function prepareFile()', '}']],
  },
  'live-test': {
    file: 'test/live.test.ts',
    passages: [['for (let round = 0; round < 60', '  }']],
  },
};
