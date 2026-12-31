/**
 * Remembers settings in the browser. Some browsers do not allow that, for example in private
 * windows.
 */

export function readSetting(name: string): string | null {
  try {
    return localStorage.getItem(`unpause.${name}`);
  } catch {
    return null;
  }
}

export function writeSetting(name: string, value: string) {
  try {
    localStorage.setItem(`unpause.${name}`, value);
  } catch {
    // The setting then only lasts until the page is closed.
  }
}
