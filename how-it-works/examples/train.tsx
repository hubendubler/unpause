/** The first messages of the file. The reader goes from one to the next and fills the index. */

import { useSignal } from '@preact/signals';
import { whole } from '../../src/ui/format';
import { useDrawing } from '../drawing/use-drawing';
import type { Beginning, IndexedMessage } from '../engine/beginning';
import { toHex } from '../format';
import { TrainDrawing } from './train-drawing';

/** The last four bits of the header byte. */
const LOCAL_NUMBER = 0b1111;

export function Train({ beginning }: { beginning: Beginning }) {
  const { messages, messageCount } = beginning;
  const step = useSignal(0);
  const [canvas, drawing] = useDrawing(element => new TrainDrawing(element, beginning));
  const goTo = (next: number) => {
    step.value = next;
    drawing.current!.goTo(next);
  };
  const isAtEnd = step.value === messages.length - 1;
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="The beginning of the file as a train. Every wagon is a message and carries its bytes. Somebody walks over the wagons with a notebook."
      />
      <p class="caption" aria-live="polite">
        {describe(beginning, step.value)}
        {isAtEnd && ` It goes on like this for all ${whole(messageCount)} messages.`}
      </p>
      <div class="actions">
        <button
          type="button"
          class="action main"
          disabled={isAtEnd}
          onClick={() => goTo(step.value + 1)}
        >
          Next message
        </button>
        <button type="button" class="action" disabled={step.value === 0} onClick={() => goTo(0)}>
          Back to the start
        </button>
      </div>
      <IndexTable messages={messages} current={step.value} />
    </>
  );
}

function describe({ bytes, messages }: Beginning, index: number) {
  const { offset, size, isDefinition, fieldCount } = messages[index];
  const header = bytes[offset];
  const number = header & LOCAL_NUMBER;
  return (
    <>
      Byte {offset} is <code>{toHex(header)}</code>.{' '}
      {isDefinition
        ? `The bit for definitions is set, so this is a definition message. The local number is ${number}. It has 6 bytes, and 3 more for each of its ${fieldCount} fields, so ${size} in all.`
        : `The bit for definitions is not set, so this is a data message. It uses the last definition with the local number ${number}, and that one says: ${size} bytes.`}{' '}
      The next message begins at {offset} + {size} = {offset + size}.
    </>
  );
}

/** The index up to the current message. */
function IndexTable({ messages, current }: { messages: IndexedMessage[]; current: number }) {
  const rows: [name: string, valueOf: (message: IndexedMessage) => number][] = [
    ['offsets', message => message.offset],
    ['definitionIds', message => message.definitionId],
    ['definitionFlags', message => Number(message.isDefinition)],
  ];
  return (
    <div class="scroll index" tabIndex={0} role="group" aria-label="The index">
      <table>
        <tbody>
          <tr>
            <th scope="row">Message</th>
            {messages.map((_, i) => (
              <td key={i} class={i === current ? 'now' : ''}>
                {i <= current && i}
              </td>
            ))}
          </tr>
          {rows.map(([name, valueOf]) => (
            <tr key={name}>
              <th scope="row">
                <code>{name}</code>
              </th>
              {messages.map((message, i) => (
                <td key={i} class={`${i <= current ? 'filled' : ''} ${i === current ? 'now' : ''}`}>
                  {i <= current && valueOf(message)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
