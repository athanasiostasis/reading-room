import { passages, passagesForEdition } from './passages.js?v=3';

export const referenceFont = 'montserrat';
export const referencePosition = 5;
export const roundCount = passages.length;
export const sessionIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const spacingSettings = [
  ...[0.4, 0.8, 1.2, 1.6, 2].map(letterSpacingPt => ({ letterSpacingPt, lineHeightPt: 20 })),
  ...[20.4, 20.8, 21.2, 21.6, 21.8].map(lineHeightPt => ({ letterSpacingPt: 0, lineHeightPt })),
];

export const validDuration = value => Number.isSafeInteger(value) && value > 0;
export const validOrder = order => Array.isArray(order) && order.length === roundCount &&
  new Set(order).size === roundCount &&
  order.every(position => Number.isInteger(position) && position >= 1 && position <= roundCount);

export function fontSets(ids, edition) {
  const candidates = ids.filter(id => id !== referenceFont).sort();
  const expected = edition === 1 ? 99 : edition === 2 || edition === 3 ? 49 : 0;
  if (new Set(ids).size !== ids.length || !ids.includes(referenceFont) ||
      !expected || candidates.length !== expected) {
    throw new Error(`Invalid font pool for study edition ${edition}.`);
  }
  if (edition === 1) {
    return Array.from({ length: 11 }, (_, set) =>
      candidates.filter((_, position) => position % 11 === set));
  }
  const perSet = roundCount - 1;
  // Consecutive sets continue around the pool, so any prefix stays balanced.
  return candidates.map((_, set) => Array.from({ length: perSet }, (_, position) =>
    candidates[(set * perSet + position) % candidates.length]));
}

export function readingRounds(ids, edition) {
  const texts = passagesForEdition(edition);
  return ids.map((font, index) => ({ position: index + 1, font, text: texts[index] }));
}

export function spacingRoundsFor(ids, timings, edition) {
  const fastest = timings.reduce((best, time, index) => time < timings[best] ? index : best, 0);
  return readingRounds(Array(roundCount).fill(ids[fastest]), edition).map((round, index) => ({
    ...round, ...spacingSettings[index],
  }));
}
