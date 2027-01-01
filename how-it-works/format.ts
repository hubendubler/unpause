/** Converts numbers to text, in addition to the functions of the app. */

export const toHex = (byte: number) => byte.toString(16).padStart(2, '0').toUpperCase();

export function decimal(value: number, digits: number): string {
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  return value.toLocaleString('en', options).replace('-', '−');
}
