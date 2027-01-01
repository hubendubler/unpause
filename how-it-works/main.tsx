/** Starts the page. The pictures come first, because the examples need a ride. */

import { render } from 'preact';
import { type OpenRide, SAMPLE_RIDE } from '../src/engine/engine';
import { miles } from '../src/ui/format';
import '../src/fonts/sofia-sans.css';
import '../src/ui/timeline/timeline.css';
import { followReader } from './contents';
import { type Connection, connect } from './engine/connection';
import { loadLargeRide } from './engine/large-ride';
import { Bells } from './examples/bells';
import { Bytes } from './examples/bytes';
import { Cabinet } from './examples/cabinet';
import { Desk } from './examples/desk';
import { Easel } from './examples/easel';
import { Gestures } from './examples/gestures';
import { Kitchen } from './examples/kitchen';
import { Loop } from './examples/loop';
import { LoopCount } from './examples/loop-count';
import { startOpener } from './examples/opener';
import { Reminder } from './examples/pause-button';
import { Race } from './examples/race';
import { Recorder } from './examples/recorder';
import { Sheets } from './examples/sheets';
import { Stones } from './examples/stones';
import { Train } from './examples/train';
import { Zoom } from './examples/zoom';
import { showLargeRide } from './large-timeline?second-copy';
import { drawPictures } from './pictures';
import { prepareMeasurement } from './steps-table';
import { startTimeline } from './timeline';
import './styles/page.css';
import './styles/examples.css';

const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;

// The text of the page is about kilometres, also if the reader has chosen miles in the app.
miles.value = false;
startOpener();
drawPictures();
followReader();
prepareMeasurement();
void startExamples();

async function startExamples() {
  const engine = await connect();
  const openRide = await engine.call('open', SAMPLE_RIDE);
  startTimeline(openRide);
  await showExamples(engine, openRide);
  // The large ride is created before the reader arrives at the examples that need it.
  whenClose(find('#race'), loadLargeRide);
  whenClose(find('#large'), async () => showLargeRide(await loadLargeRide()));
}

async function showExamples(engine: Connection, openRide: OpenRide) {
  const comparison = await engine.call('compare');
  const beginning = await engine.call('readBeginning');
  render(<Recorder comparison={comparison} openRide={openRide} />, find('#recorder'));
  render(<Bytes comparison={comparison} openRide={openRide} />, find('#bytes'));
  render(<Train beginning={beginning} />, find('#train'));
  new Cabinet(document.querySelector('#cabinet')!);
  render(<Kitchen engine={engine} />, find('#kitchen'));
  render(<Stones />, find('#stones'));
  render(<Race />, find('#race'));
  render(<Zoom openRide={openRide} />, find('#zoom'));
  render(<Loop />, find('#loop'));
  render(<LoopCount />, find('#loop-count'));
  render(<Easel />, find('#easel'));
  render(<Bells openRide={openRide} />, find('#bells'));
  render(<Sheets />, find('#sheets'));
  render(<Gestures />, find('#gestures-try'));
  render(<Desk engine={engine} openRide={openRide} />, find('#desk'));
  render(<Reminder />, find('#reminder'));
}

/** Calls the function once, when the reader is less than two screens away from the element. */
function whenClose(element: HTMLElement, run: () => void) {
  const observer = new IntersectionObserver(
    ([{ isIntersecting }]) => {
      if (!isIntersecting) return;
      observer.disconnect();
      run();
    },
    // Inside of a frame, the margin only works if the root is given.
    { root: document, rootMargin: '200% 0px' },
  );
  observer.observe(element);
}
