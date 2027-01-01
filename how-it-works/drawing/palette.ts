/** The colours of the drawings. */

export interface Palette {
  ink: string;
  /** The colour of the page. Objects are filled with it, so that they cover what is behind them. */
  page: string;
  yellow: string;
  blue: string;
  grey: string;
  red: string;
  /** Pink cheeks. */
  blush: string;
}

const LIGHT: Palette = {
  ink: '#17181a',
  page: '#ffffff',
  yellow: '#f7b80a',
  blue: '#b9d6ee',
  grey: '#e6e6e1',
  red: '#cc0a0a',
  blush: '#f7c9b4',
};

/** Like chalk on asphalt. */
const DARK: Palette = {
  ink: '#f1f1ee',
  page: '#1a1a19',
  yellow: '#c99306',
  blue: '#2f5573',
  grey: '#38393b',
  red: '#e0523f',
  blush: '#7a4a3c',
};

/** For things that have to stand out. It is the same in the dark, and so is the writing on it. */
export const SIGNAL_YELLOW = '#f7b80a';
export const INK_ON_YELLOW = '#17181a';

const prefersDark = matchMedia('(prefers-color-scheme: dark)');

export function currentPalette(): Palette {
  const { theme } = document.documentElement.dataset;
  const isDark = theme ? theme === 'dark' : prefersDark.matches;
  return isDark ? DARK : LIGHT;
}

export function onPaletteChange(listener: () => void) {
  prefersDark.addEventListener('change', listener);
  new MutationObserver(listener).observe(document.documentElement, {
    attributeFilter: ['data-theme'],
  });
}
