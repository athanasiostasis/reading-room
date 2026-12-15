import { api, resultCode } from './study-requests.js?v=3';

const main = document.querySelector('#main');
const phaseLabel = document.querySelector('#phase');
const announcer = document.querySelector('#announcer');
const loadedFonts = new Map();
const countdownSeconds = 3;
const checkpointKey = resultCode
  ? `reading-room-pages-v1:${new URL('.', import.meta.url).pathname}:${new URLSearchParams(location.search).get('set') ?? ''}`
  : 'reading-room-session-v1';

let view = 'welcome';
let practiceRound;
let study;
let current;
let frame;
let rankingLocked;
let checkpoint;
let checkpointStored = true;

const button = (label, action, kind = '') =>
  `<button type="button" class="button${kind ? ` button-${kind}` : ''}" data-action="${action}">${label}</button>`;

function readCheckpoint() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(checkpointKey));
    if (saved && typeof saved.id === 'string') return saved;
  } catch (error) {
    console.warn('Could not read the saved study checkpoint.', error);
  }
  return null;
}

function remember(next) {
  checkpoint = next;
  try {
    if (next) sessionStorage.setItem(checkpointKey, JSON.stringify(next));
    else sessionStorage.removeItem(checkpointKey);
    checkpointStored = true;
  } catch (error) {
    checkpointStored = false;
    console.warn('Could not store the study checkpoint in this tab.', error);
  }
}

function newSessionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function notice(message) {
  const element = main.querySelector('#notice');
  element.hidden = !message;
  element.textContent = message;
}

function saveNotice(error) {
  notice(checkpointStored ? error.message : `${error.message} Keep this tab open to retry.`);
}

function announce(message) {
  announcer.textContent = message;
}

function focusScreen(selector) {
  window.scrollTo(0, 0);
  main.querySelector(selector)?.focus({ preventScroll: true });
}

const studyFamily = id => `Study-${id}`;

function loadFont(id) {
  if (!loadedFonts.has(id)) {
    const source = new URL(`./fonts/${id}.woff2`, import.meta.url);
    const face = new FontFace(studyFamily(id), `url("${source.href}") format("woff2")`);
    const pending = face.load().then(font => {
      document.fonts.add(font);
      return font.family;
    }).catch(error => {
      loadedFonts.delete(id);
      throw new Error('The typeface could not load. Check your connection and try again.', { cause: error });
    });
    loadedFonts.set(id, pending);
  }
  return loadedFonts.get(id);
}

function roundScreen(content, actions = '', focus = true) {
  const { isPractice, isSpacing, round, rounds } = current;
  phaseLabel.textContent = isPractice ? 'Practice' : isSpacing ? 'Part 2' : 'Reading';
  const markers = !isPractice ? `<div class="progress" aria-hidden="true">${
    rounds.map(({ position }) => `<span class="${
      position < round.position ? 'passed' : position === round.position ? 'current' : ''
    }"></span>`).join('')
  }</div>` : '';

  main.innerHTML = `<section class="study" aria-labelledby="round-title">
    <div class="context"><h1 id="round-title" tabindex="-1">${
      isPractice ? 'Practice round' : `Passage ${round.position} of ${rounds.length}`
    }</h1></div>
    ${markers}
    <div class="round-panel"><div class="round-body">${content}</div><div class="round-actions">${actions}</div></div>
    <p class="notice" id="notice" role="status" hidden></p>
  </section>`;
  if (focus) focusScreen('#round-title');
}

function roundMessage(title, text, actions) {
  roundScreen(`<div class="round-copy"><h2 tabindex="-1">${title}</h2>${text ? `<p>${text}</p>` : ''}</div>`,
    actions, false);
  focusScreen('.round-copy h2');
}

async function startPractice(control) {
  control.disabled = true;
  control.textContent = 'Loading practice…';
  notice('');
  try {
    practiceRound ??= await api('practice');
    beginRound(practiceRound);
  } catch (error) {
    control.disabled = false;
    control.textContent = 'Start practice';
    notice(error.message);
    control.focus();
  }
}

async function confirmStudy(control) {
  control.disabled = true;
  control.textContent = 'Preparing study…';
  notice('');
  try {
    if (!checkpoint) remember({ id: newSessionId(), pending: { kind: 'start' } });
    study = await sendPending();
    preloadTypefaces();
    beginRound(study.rounds[0]);
  } catch (error) {
    control.disabled = false;
    control.textContent = 'Confirm and start test';
    saveNotice(error);
    control.focus();
  }
}

function preloadTypefaces() {
  for (const { font } of study.rounds) {
    // Each round awaits its font and retries any failed preload.
    loadFont(font).catch(() => {});
  }
}

async function beginRound(round, isSpacing = false) {
  const isPractice = round === practiceRound;
  const rounds = isPractice ? [round] : isSpacing ? study.spacingRounds : study.rounds;
  current = { round, rounds, isPractice, isSpacing };
  view = 'preparing';
  roundMessage('Preparing the passage', 'The countdown starts as soon as the typeface is ready.');
  try {
    current.family = await loadFont(round.font);
  } catch (error) {
    view = 'font-error';
    roundMessage('The passage is not ready', 'A reading round only starts when its assigned typeface has loaded.',
      button('Try again', 'retry-round'));
    notice(error.message);
    return;
  }
  if (document.hidden) {
    interruptRound();
    return;
  }
  view = 'countdown';
  roundScreen(`<div class="round-copy"><h2>Get ready</h2><p class="countdown" aria-hidden="true">${countdownSeconds}</p><p>Read the passage when it appears.</p></div>`);
  announce(`The passage will appear in ${countdownSeconds} seconds.`);
  const clock = main.querySelector('.countdown');
  const deadline = performance.now() + countdownSeconds * 1000;

  function tick(now) {
    const remaining = Math.ceil((deadline - now) / 1000);
    if (remaining > 0) {
      if (clock.textContent !== String(remaining)) clock.textContent = remaining;
      frame = requestAnimationFrame(tick);
    } else if (document.hidden) {
      interruptRound();
    } else {
      revealPassage();
    }
  }
  frame = requestAnimationFrame(tick);
}

function roundPath(id, position, isSpacing, action) {
  const section = isSpacing ? 'spacing/rounds' : 'rounds';
  return `studies/${id}/${section}/${position}/${action}`;
}

async function sendPending() {
  const { id, pending } = checkpoint;
  let result;
  switch (pending.kind) {
    case 'start':
      result = await api('studies', { id });
      break;
    case 'reading':
      result = await api(roundPath(id, pending.position, pending.isSpacing, 'stop'), {
        milliseconds: pending.milliseconds, presented: true,
      });
      break;
    case 'ranking':
      result = await api(`studies/${id}/ranking`, { order: pending.order });
      break;
    default:
      throw new Error('The saved action could not be restored.');
  }
  remember({ id });
  return result;
}

function revealPassage() {
  view = 'reading';
  roundScreen('<p class="passage reading-text" tabindex="-1"></p>', button('Stop', 'stop', 'stop'), false);
  if (!current.isPractice) main.querySelector('.round-actions button').classList.add('round-control');
  const passage = main.querySelector('.reading-text');
  passage.textContent = current.round.text;
  passage.style.fontFamily = current.family;
  if (current.isSpacing) {
    passage.style.letterSpacing = `${current.round.letterSpacingPt}pt`;
    passage.style.lineHeight = `${current.round.lineHeightPt}pt`;
  }
  passage.focus({ preventScroll: true });
  current.started = performance.now();
  if (!current.isPractice) {
    api(roundPath(study.id, current.round.position, current.isSpacing, 'present'), {}, { retry: false })
      .catch(error => console.warn('Could not record the passage presentation before Stop.', error));
  }
}

function interruptRound() {
  cancelAnimationFrame(frame);
  view = 'interrupted';
  announce('');
  roundMessage('Round interrupted', 'The study was out of view. Restart this round when you are ready.',
    button('Restart round', 'retry-round'));
}

function stopReading(event) {
  if (view !== 'reading') return;
  const clicked = event.timeStamp >= current.started ? event.timeStamp : performance.now();
  if (current.isPractice) {
    view = 'practice-done';
    roundMessage('Practice complete', '',
      button('Confirm and start test', 'confirm') + button('Practice again', 'practice-again', 'secondary'));
  } else {
    remember({ id: study.id, pending: {
      kind: 'reading', position: current.round.position, isSpacing: current.isSpacing,
      milliseconds: Math.max(1, Math.round(clicked - current.started)),
    } });
    saveReading();
  }
}

function readingResult(title, text, label, action) {
  const body = main.querySelector('.round-body');
  let result = body.querySelector('.round-result');
  if (!result) {
    result = document.createElement('div');
    result.className = 'round-copy round-result';
    body.append(result);
    main.querySelector('.progress .current').className = 'passed';
  }
  result.innerHTML = `<h2 tabindex="-1">${title}</h2><p>${text}</p>`;
  const control = main.querySelector('.round-control');
  control.classList.remove('button-stop');
  control.textContent = label;
  control.dataset.action = action;
  control.disabled = action === 'saving';
  result.querySelector('h2').focus({ preventScroll: true });
}

async function saveReading() {
  view = 'saving';
  notice('');
  readingResult('Reading complete', 'Saving this round…', 'Saving…', 'saving');
  try {
    await sendPending();
  } catch (error) {
    if (error.status === 404) return showMissingSession();
    view = 'save-error';
    if (error.status === 409) {
      readingResult('Reading complete', 'Check the progress already saved for this session.', 'Resume study', 'restore-study');
    } else {
      readingResult('Reading complete', 'You can retry without reading the passage again.', 'Retry save', 'retry-save');
    }
    saveNotice(error);
    return;
  }
  view = 'stopped';
  const last = current.round.position === current.rounds.length;
  const lastMessage = current.isSpacing ? 'Press Continue to finish the study.' : 'Next, rank the typefaces you just read.';
  readingResult(last ? 'All passages read' : 'Reading saved',
    last ? lastMessage : 'Start the next countdown when you are ready.',
    last ? 'Continue' : 'Next', 'next');
}

function shuffledRounds() {
  const samples = [...study.rounds];
  for (let i = samples.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [samples[i], samples[j]] = [samples[j], samples[i]];
  }
  return samples.map((round, index) => ({ ...round, label: `Sample ${String.fromCharCode(65 + index)}` }));
}

function showRanking() {
  view = 'ranking';
  phaseLabel.textContent = 'Preferences';
  rankingLocked = false;
  main.innerHTML = `<section class="ranking" aria-labelledby="rank-title">
    <h1 id="rank-title" tabindex="-1">Rank the typefaces</h1>
    <p class="lede" id="rank-help">Drag the lines to put your favorite at the top and your least favorite at the bottom. You can also use the arrow buttons.</p>
    <ol class="rank-list" role="list" aria-label="Typeface ranking" aria-describedby="rank-help"></ol>
    <div class="rank-actions">${button('Save ranking', 'save-ranking')}</div>
    <p class="notice" id="notice" role="status" hidden></p>
  </section>`;
  const list = main.querySelector('.rank-list');
  for (const { position, label, font, text } of shuffledRounds()) {
    const sample = document.createElement('li');
    sample.className = 'rank-row';
    sample.dataset.position = position;
    sample.dataset.label = label;
    sample.innerHTML = `<span class="rank-handle" aria-hidden="true"><svg width="16" height="22" viewBox="0 0 16 22" fill="currentColor">
      <circle cx="5" cy="5" r="1.4"/><circle cx="11" cy="5" r="1.4"/>
      <circle cx="5" cy="11" r="1.4"/><circle cx="11" cy="11" r="1.4"/>
      <circle cx="5" cy="17" r="1.4"/><circle cx="11" cy="17" r="1.4"/>
    </svg></span>
    <span class="rank-number" aria-hidden="true"></span>
    <p class="rank-line"><span class="sr-only"></span><span class="rank-preview" aria-hidden="true"></span></p>
    <div class="rank-controls">
      <button type="button" class="icon-button" data-action="up" aria-label="Move ${label} up">&#8593;</button>
      <button type="button" class="icon-button" data-action="down" aria-label="Move ${label} down">&#8595;</button>
    </div>`;
    const preview = sample.querySelector('.rank-preview');
    preview.style.fontFamily = studyFamily(font);
    preview.textContent = text;
    sample.querySelector('.sr-only').textContent = `${label}: ${text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text}`;
    list.append(sample);
  }
  updateRanking(list);
  enableRankDrag(list);
  focusScreen('#rank-title');
}

function updateRanking(list) {
  for (const [index, row] of [...list.children].entries()) {
    row.querySelector('.rank-number').textContent = index + 1;
    row.querySelector('[data-action="up"]').disabled = rankingLocked || index === 0;
    row.querySelector('[data-action="down"]').disabled = rankingLocked || index === list.children.length - 1;
  }
}

function announceRank(row) {
  announce(`${row.dataset.label} moved to rank ${row.querySelector('.rank-number').textContent}.`);
}

function moveRankingRow(control) {
  const row = control.closest('.rank-row');
  const list = row.parentElement;
  if (list.classList.contains('is-sorting')) return;
  const up = control.dataset.action === 'up';
  const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
  if (!neighbor) return;
  list.insertBefore(row, up ? neighbor : neighbor.nextElementSibling);
  updateRanking(list);
  announceRank(row);
  (control.disabled ? row.querySelector('button:not(:disabled)') : control).focus();
}

function enableRankDrag(list) {
  let drag;
  let scrollFrame;

  function reorder() {
    const next = [...list.children].find(row => {
      if (row === drag.row) return false;
      const { top, height } = row.getBoundingClientRect();
      return drag.y < top + height / 2;
    }) ?? null;
    if (next !== drag.row.nextElementSibling) {
      list.insertBefore(drag.row, next);
      updateRanking(list);
    }
  }

  function autoScroll() {
    const edge = 56;
    const above = Math.max(0, edge - drag.y);
    const below = Math.max(0, drag.y - (window.innerHeight - edge));
    const distance = Math.max(-18, Math.min(18, (below - above) / 3));
    if (distance) {
      const before = window.scrollY;
      window.scrollBy(0, distance);
      if (window.scrollY !== before) reorder();
    }
    scrollFrame = requestAnimationFrame(autoScroll);
  }

  list.addEventListener('pointerdown', event => {
    const row = event.target.closest('.rank-row');
    if (rankingLocked || drag || !row || !event.isPrimary || event.button !== 0 ||
      event.target.closest('button') || (event.pointerType !== 'mouse' && !event.target.closest('.rank-handle'))) return;
    event.preventDefault();
    drag = { row, id: event.pointerId, y: event.clientY, initialNext: row.nextElementSibling };
    list.setPointerCapture(event.pointerId);
  });

  list.addEventListener('pointermove', event => {
    if (rankingLocked || drag?.id !== event.pointerId) return;
    if (!list.classList.contains('is-sorting')) {
      if (Math.abs(event.clientY - drag.y) < 4) return;
      list.classList.add('is-sorting');
      drag.row.classList.add('is-dragging');
      scrollFrame = requestAnimationFrame(autoScroll);
    }
    drag.y = event.clientY;
    reorder();
  });

  function finish(event, canceled) {
    if (drag?.id !== event.pointerId) return;
    if (drag.row.nextElementSibling !== drag.initialNext) {
      if (canceled) {
        list.insertBefore(drag.row, drag.initialNext);
        updateRanking(list);
      } else {
        announceRank(drag.row);
      }
    }
    cancelAnimationFrame(scrollFrame);
    list.classList.remove('is-sorting');
    drag.row.classList.remove('is-dragging');
    drag = undefined;
  }

  list.addEventListener('pointerup', event => finish(event, false));
  list.addEventListener('pointercancel', event => finish(event, true));
  list.addEventListener('lostpointercapture', event => finish(event, true));
}

async function saveRanking(control) {
  const list = main.querySelector('.rank-list');
  if (list.classList.contains('is-sorting')) return;
  const order = [...list.children].map(row => Number(row.dataset.position));
  rankingLocked = true;
  list.classList.add('is-locked');
  updateRanking(list);
  control.disabled = true;
  control.textContent = 'Saving…';
  notice('');
  remember({ id: study.id, pending: { kind: 'ranking', order } });
  try {
    await sendPending();
  } catch (error) {
    if (error.status === 404) return showMissingSession();
    control.disabled = false;
    control.textContent = error.status === 409 ? 'Resume study' : 'Retry save';
    if (error.status === 409) control.dataset.action = 'restore-study';
    saveNotice(error);
    control.focus();
    return;
  }
  showSpacingIntro();
}

function studyMessage(phase, title, text, actions = '') {
  phaseLabel.textContent = phase;
  main.innerHTML = `<section class="completion" aria-labelledby="message-title">
    <h1 id="message-title" tabindex="-1">${title}</h1>
    <p class="lede">${text}</p>
    ${actions}
    <p class="notice" id="notice" role="status" hidden></p>
  </section>`;
  focusScreen('#message-title');
}

function showSpacingIntro() {
  view = 'spacing-intro';
  studyMessage('Part 2', 'Read the passages again', 'Press Stop as soon as you finish each passage.',
    button('Next', 'start-spacing'));
}

function showMissingSession() {
  view = 'session-missing';
  studyMessage('', 'This session is no longer available', 'Start a new session to continue.',
    button('Start new session', 'start-over'));
}

async function savedProgress() {
  const { id, pending } = checkpoint;
  if (pending) {
    try {
      await sendPending();
    } catch (error) {
      if (error.status !== 409 || pending.kind === 'start') throw error;
      const progress = await api(`studies/${id}`);
      const alreadySaved = pending.kind === 'ranking' ? progress.ranked :
        (pending.isSpacing ? progress.spacingReadCount : progress.readCount) >= pending.position;
      if (!alreadySaved) throw error;
      remember({ id });
      return progress;
    }
  }
  return api(`studies/${id}`);
}

async function restoreStudy() {
  view = 'restoring';
  studyMessage('', 'Restoring your session', 'Checking your saved progress.');
  try {
    study = await savedProgress();
    if (!study.ranked && study.readCount === study.rounds.length) {
      await Promise.all(study.rounds.map(({ font }) => loadFont(font)));
      showRanking();
    } else if (study.ranked && !study.spacingRounds.length) {
      showSpacingIntro();
    } else if (study.ranked && study.spacingReadCount === study.spacingRounds.length) {
      showCompletion();
    } else {
      view = 'resume';
      preloadTypefaces();
      studyMessage('', 'Continue your session', 'Start the next countdown when you are ready.',
        button('Continue', 'resume-round'));
    }
  } catch (error) {
    if (error.status === 404) return showMissingSession();
    view = 'restore-error';
    studyMessage('', 'Your session is not ready', 'Try to load your session again.',
      button('Retry', 'restore-study'));
    saveNotice(error);
  }
}

async function startSpacing(control) {
  control.disabled = true;
  control.textContent = 'Preparing test…';
  notice('');
  try {
    const { rounds } = await api(`studies/${study.id}/spacing`, {});
    study.spacingRounds = rounds;
    beginRound(rounds[0], true);
  } catch (error) {
    if (error.status === 404) return showMissingSession();
    control.disabled = false;
    control.textContent = 'Next';
    notice(error.message);
    control.focus();
  }
}

function showCompletion() {
  view = 'complete';
  if (!resultCode) remember(null);
  phaseLabel.textContent = 'Study complete';
  main.innerHTML = `<section class="completion" aria-labelledby="complete-title">
    <div class="completion-symbol" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <path d="m5 12 4 4L19 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg></div>
    <h1 id="complete-title" tabindex="-1">Thank you for taking part.</h1>
    ${resultCode ? `<p class="lede">Send this code to the person who shared the study. Copy it before you close this tab.</p>
    <label class="sr-only" for="result-code">Result code</label>
    <input class="result-code" id="result-code" type="text" readonly spellcheck="false">
    ${button('Copy result code', 'copy-result')}
    <p class="notice" id="notice" role="status" hidden></p>` : ''}
  </section>`;
  if (resultCode) {
    try {
      main.querySelector('#result-code').value = resultCode(study.id);
    } catch (error) {
      studyMessage('Study complete', 'The result code is not ready', 'Try to load your saved results again.',
        button('Retry', 'restore-study'));
      saveNotice(error);
      return;
    }
  }
  focusScreen('#complete-title');
}

async function copyResult(control) {
  const field = main.querySelector('#result-code');
  notice('');
  try {
    await navigator.clipboard.writeText(field.value);
    control.textContent = 'Result code copied';
    announce('Result code copied.');
  } catch {
    field.select();
    field.focus();
    notice('Copy the selected code to send your results.');
  }
}

main.addEventListener('click', event => {
  const control = event.target.closest('button[data-action]');
  if (!control || control.disabled) return;
  const { action } = control.dataset;
  switch (action) {
    case 'practice': startPractice(control); break;
    case 'practice-again': beginRound(practiceRound); break;
    case 'confirm': confirmStudy(control); break;
    case 'retry-round': beginRound(current.round, current.isSpacing); break;
    case 'stop': stopReading(event); break;
    case 'retry-save': saveReading(); break;
    case 'next':
      if (current.round.position < current.rounds.length) {
        beginRound(current.rounds[current.round.position], current.isSpacing);
      } else if (current.isSpacing) {
        showCompletion();
      } else {
        showRanking();
      }
      break;
    case 'up': case 'down': moveRankingRow(control); break;
    case 'save-ranking': saveRanking(control); break;
    case 'start-spacing': startSpacing(control); break;
    case 'copy-result': copyResult(control); break;
    case 'restore-study': restoreStudy(); break;
    case 'resume-round':
      if (study.ranked) beginRound(study.spacingRounds[study.spacingReadCount], true);
      else beginRound(study.rounds[study.readCount]);
      break;
    case 'start-over': remember(null); window.location.reload(); break;
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && (view === 'countdown' || view === 'reading')) interruptRound();
});

checkpoint = readCheckpoint();
if (checkpoint) restoreStudy();
else main.querySelector('[data-action="practice"]').disabled = false;
