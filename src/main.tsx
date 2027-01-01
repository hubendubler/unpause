import { render } from 'preact';
import { App } from './ui/page/app';
import './fonts/sofia-sans.css';
import './ui/base.css';
import './ui/timeline/timeline.css';
import './ui/styles.css';

render(<App />, document.getElementById('app')!);
