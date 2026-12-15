import { practice } from './passages.js?v=3';
import { edition, fontIds } from './pages-fonts.js?v=3';
import { encodeResult } from './result-code.js?v=3';
import {
  fontSets, readingRounds, referenceFont, referencePosition, roundCount, sessionIdPattern,
  spacingRoundsFor, validDuration, validOrder,
} from './study-design.js?v=3';

const sets = fontSets(fontIds, edition);
const storagePrefix = `reading-room-results-v1:${new URL('.', import.meta.url).pathname}:`;
const requestedSet = new URLSearchParams(location.search).get('set');
const validSet = requestedSet === null ||
  (/^[1-9]\d*$/.test(requestedSet) && Number(requestedSet) <= sets.length);

function failure(status, message, cause) {
  return Object.assign(new Error(message, { cause }), { status });
}

function load(id) {
  try {
    return JSON.parse(sessionStorage.getItem(storagePrefix + id));
  } catch (error) {
    throw failure(500, 'The saved session could not be read in this tab.', error);
  }
}

function save(state) {
  try {
    sessionStorage.setItem(storagePrefix + state.id, JSON.stringify(state));
  } catch (error) {
    throw failure(500, 'This browser could not save the study. Allow browser storage and try again.', error);
  }
}

function readCount(rows) {
  return rows.filter(row => row?.[0] != null).length;
}

function spacingRounds(state) {
  return state.spacingStarted ? spacingRoundsFor(state.fonts, state.first.map(([time]) => time), state.edition) : [];
}

function start(id) {
  if (typeof id !== 'string' || !sessionIdPattern.test(id)) {
    throw failure(400, 'The study session ID is invalid.');
  }
  const saved = load(id);
  if (saved) return { id, rounds: readingRounds(saved.fonts, saved.edition) };
  const set = requestedSet === null ? 1 + Math.floor(Math.random() * sets.length) : Number(requestedSet);
  const fonts = [...sets[set - 1]];
  for (let i = fonts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [fonts[i], fonts[j]] = [fonts[j], fonts[i]];
  }
  fonts.splice(referencePosition - 1, 0, referenceFont);
  save({ edition, id, set, fonts, startedAt: Date.now(), first: [], second: [], order: null,
    rankedAt: null, spacingStarted: false });
  return { id, rounds: readingRounds(fonts, edition) };
}

function updateReading(state, readings, index, action, body) {
  if (action === 'stop' && !validDuration(body.milliseconds)) {
    throw failure(400, 'The reading time is invalid.');
  }
  if (index > 0 && readings[index - 1]?.[0] == null) {
    throw failure(409, 'Finish the previous reading round first.');
  }
  const previous = readings[index];
  if (action === 'present' && previous) return { saved: true };
  if (previous?.[0] != null) {
    if (previous[0] === body.milliseconds) return { saved: true };
    throw failure(409, 'This round already has a reading time.');
  }
  readings[index] = [action === 'stop' ? body.milliseconds : null, previous?.[1] ?? Date.now()];
  save(state);
  return { saved: true };
}

export async function api(path, body) {
  if (!validSet) throw failure(400, `This study link is not valid. Use a link for set 1 to ${sets.length}.`);
  if (path === 'practice') return practice;
  if (path === 'studies') return start(body.id);

  const [, id, stage, section, position, action, extra] = path.split('/');
  const state = load(id);
  if (!state) throw failure(404, 'This study session was not found.');
  if (!stage) {
    return {
      id, rounds: readingRounds(state.fonts, state.edition), readCount: readCount(state.first),
      ranked: state.order !== null, spacingRounds: spacingRounds(state), spacingReadCount: readCount(state.second),
    };
  }
  if (stage === 'ranking' && !section) {
    const { order } = body;
    if (!validOrder(order)) throw failure(400, 'Rank each of the ten samples once.');
    if (readCount(state.first) !== roundCount) throw failure(409, 'Finish all ten reading rounds before ranking.');
    if (state.order) {
      if (state.order.every((value, index) => value === order[index])) return { saved: true };
      throw failure(409, 'This ranking has already been saved.');
    }
    state.order = order;
    state.rankedAt = Date.now();
    save(state);
    return { saved: true };
  }
  if (stage === 'spacing' && !section) {
    if (!state.order) throw failure(409, 'Save your typeface ranking first.');
    if (!state.spacingStarted) {
      state.spacingStarted = true;
      save(state);
    }
    return { rounds: spacingRounds(state) };
  }

  const isSpacing = stage === 'spacing' && section === 'rounds';
  const round = Number(isSpacing ? position : section);
  const operation = isSpacing ? action : position;
  if (!(isSpacing ? state.spacingStarted && !extra : stage === 'rounds' && !action) ||
      !Number.isInteger(round) || round < 1 || round > roundCount ||
      (operation !== 'present' && operation !== 'stop')) {
    throw failure(404, 'This reading round was not found.');
  }
  return updateReading(state, isSpacing ? state.second : state.first, round - 1, operation, body);
}

export function resultCode(id) {
  const state = load(id);
  if (!state?.order || readCount(state.first) !== roundCount || readCount(state.second) !== roundCount) {
    throw failure(409, 'Finish the study to get your result code.');
  }
  const { edition: savedEdition, fonts, set, startedAt, rankedAt, first, order, second } = state;
  return encodeResult({ edition: savedEdition, id, fonts, set, startedAt, rankedAt, first, order, second });
}
