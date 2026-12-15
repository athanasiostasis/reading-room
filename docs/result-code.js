import {
  fontSets, referenceFont, referencePosition, roundCount, sessionIdPattern, validDuration, validOrder,
} from './study-design.js?v=3';

const prefix = 'RR1.';

export function encodeResult(result) {
  const bytes = new TextEncoder().encode(JSON.stringify(result));
  const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
  return prefix + encoded.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const validTimestamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 253402300799999;
const validReadings = readings => Array.isArray(readings) && readings.length === roundCount &&
  readings.every(reading => Array.isArray(reading) && reading.length === 2 &&
    validDuration(reading[0]) && validTimestamp(reading[1]));

export function decodeResult(code, fontsForEdition) {
  const source = code.trim();
  const encoded = source.slice(prefix.length);
  if (!source.startsWith(prefix) || source.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('Paste one complete Reading Room result code.');
  }
  let result;
  try {
    const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')),
      character => character.charCodeAt(0));
    result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw new Error('This result code is incomplete or damaged.', { cause: error });
  }
  const pool = fontsForEdition(result?.edition);
  if (!pool) throw new Error('This result code is for a different study edition.');
  const { id, set, fonts, startedAt, rankedAt, first, order, second } = result;
  const assigned = Number.isInteger(set) ? fontSets(pool.map(font => font.id), result.edition)[set - 1] : undefined;
  if (typeof id !== 'string' || !sessionIdPattern.test(id) || !assigned ||
      !Array.isArray(fonts) || fonts.length !== roundCount || new Set(fonts).size !== roundCount ||
      fonts[referencePosition - 1] !== referenceFont ||
      !fonts.every(font => font === referenceFont || assigned.includes(font)) ||
      !validTimestamp(startedAt) || !validTimestamp(rankedAt) || !validReadings(first) ||
      !validOrder(order) || !validReadings(second)) {
    throw new Error('This result code does not contain a valid assignment, ranking, and 20 reading times.');
  }
  return result;
}
