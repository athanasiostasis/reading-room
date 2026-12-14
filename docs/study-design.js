import { passages } from './passages.js';

export const referenceFont = 'montserrat';
export const referencePosition = 5;
export const roundCount = passages.length;
export const setCount = 11;
export const sessionIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const spacingSettings = [
  ...[0.4, 0.8, 1.2, 1.6, 2].map(letterSpacingPt => ({ letterSpacingPt, lineHeightPt: 20 })),
  ...[20.4, 20.8, 21.2, 21.6, 21.8].map(lineHeightPt => ({ letterSpacingPt: 0, lineHeightPt })),
];

export const validDuration = value => Number.isSafeInteger(value) && value > 0;
export const validOrder = order => Array.isArray(order) && order.length === roundCount &&
  new Set(order).size === roundCount &&
  order.every(position => Number.isInteger(position) && position >= 1 && position <= roundCount);

export function fontSets(ids) {
  const candidates = ids.filter(id => id !== referenceFont).sort();
  if (new Set(ids).size !== ids.length || !ids.includes(referenceFont) ||
      candidates.length !== setCount * (roundCount - 1)) {
    throw new Error('The Pages study needs Montserrat and 99 distinct comparison fonts.');
  }
  return Array.from({ length: setCount }, (_, set) =>
    candidates.filter((_, position) => position % setCount === set));
}

export function readingRounds(ids) {
  return ids.map((font, index) => ({ position: index + 1, font, text: passages[index] }));
}

export function spacingRoundsFor(ids, timings) {
  const fastest = timings.reduce((best, time, index) => time < timings[best] ? index : best, 0);
  return readingRounds(Array(roundCount).fill(ids[fastest])).map((round, index) => ({
    ...round, ...spacingSettings[index],
  }));
}
