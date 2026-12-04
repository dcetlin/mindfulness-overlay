// The options page, ordered by the questions a person brings to it: how am I
// doing (Now, with the limits on its meters, and History), what does it say
// (words), what happens when (the rungs in the order you meet them), where
// does it watch (sites), and what does it keep. Every change saves as it is
// made, with a quiet "saved"; the words save when you leave their box.

import { BOUNDS } from '../../core/settings.js';
import { normalizeSites } from '../../core/sighting.js';
import { mergeWords, formatWords, GROUPS } from '../../core/words.js';
import { AFTERWARDS } from '../../core/vocabulary.js';
import { readWordsSources } from '../words.js';
import { originsFor } from '../sites.js';
import {
  loadSettings, saveSettings, saveWordsEdits, forgetWordsEdits, loadJournal, clearJournal, loadCoreState, loadHistory,
  loadActivity, activityChanged, onStoreChange,
} from '../store.js';
import { activityExport } from '../../core/activity.js';
import { dayOf } from '../../core/history.js';
import { MESSAGE } from '../../core/cue.js';
import { readoutChangesAt } from '../../core/readout.js';
import { drawNow } from './now-panel.js';
import { drawHistory } from './history-strip.js';

/** @typedef {import('../../core/settings.js').Settings} Settings */
/** @typedef {import('../../core/vocabulary.js').Signal} Signal */

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ── saving ───────────────────────────────────────────────────────────────

/** The one quiet confirmation, at the corner. @param {string} [text] */
let savedTimer = 0;
function saved(text = 'saved') {
  const line = $('#saved');
  line.textContent = text;
  line.classList.add('on');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => line.classList.remove('on'), 1800);
}

// One change at a time, so two quick changes can't each load the old
// settings and overwrite the other. A failed write doesn't jam the queue.
let saving = Promise.resolve();

/** @param {(s: Settings) => Settings} fn */
function changeSettings(fn) {
  saving = saving
    .catch(() => {})
    .then(async () => {
      await saveSettings(fn(await loadSettings()));
      saved();
    });
  saving.catch(() => saved('not saved'));
  return saving;
}

/** @param {Settings} s @param {string} path */
const getPath = (s, path) => path.split('.').reduce((o, k) => o?.[k], /** @type {any} */ (s));
/** @param {any} s @param {string} path @param {unknown} value */
function setPath(s, path, value) {
  const keys = path.split('.');
  const lastKey = /** @type {string} */ (keys.pop());
  keys.reduce((o, k) => o[k], s)[lastKey] = value;
}

// ── what happens when ────────────────────────────────────────────────────

/** @type {Record<import('../../core/vocabulary.js').Afterwards, string>} */
const AFTERWARDS_TEXT = {
  back: 'back to the page',
  choose: 'choose: step away, or back on purpose',
  veiled: 'the page waits, veiled',
  close: 'close the tab',
};

function showOutput(name, value) {
  const out = document.querySelector(`output[data-for="${name}"]`);
  if (out) out.textContent = `${value}${out.getAttribute('data-unit') ? ' ' + out.getAttribute('data-unit') : ''}`;
}

async function initSettings() {
  for (const select of document.querySelectorAll('select[name^="afterwards."]')) {
    select.replaceChildren(...AFTERWARDS.map((a) => Object.assign(el('option', '', AFTERWARDS_TEXT[a]), { value: a })));
  }
  const settings = await loadSettings();
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[name], select[name]'))) {
    const value = getPath(settings, input.name);
    if (input.type === 'range') {
      // One set of bounds, shared with the core's validation.
      const [min, max] = BOUNDS[/** @type {keyof typeof BOUNDS} */ (input.name)];
      input.min = String(min);
      input.max = String(max);
    }
    if (input.type === 'radio') input.checked = input.value === value;
    else {
      input.value = String(value);
      showOutput(input.name, value);
    }
    input.addEventListener('input', () => {
      if (input.type === 'range') showOutput(input.name, input.value);
    });
    input.addEventListener('change', () => {
      const value = input.type === 'range' ? Number(input.value) : input.value;
      changeSettings((current) => {
        setPath(current, input.name, value);
        return current;
      });
    });
  }
}

// ── how am I doing: Now, with the limits on its meters ───────────────────

const limitHooks = {
  /** @param {string} site @param {Signal} signal @param {number} value */
  set(site, signal, value) {
    changeSettings((s) => ({ ...s, siteLimits: { ...s.siteLimits, [site]: { ...s.siteLimits[site], [signal]: value } } }));
  },
  /** @param {string} site */
  reset(site) {
    changeSettings((s) => {
      const { [site]: _, ...rest } = s.siteLimits;
      return { ...s, siteLimits: rest };
    });
  },
};

/** One timer, to the next moment the readout changes on its own; not a poll. */
let nextChange = 0;
/** Only the latest of overlapping redraws draws, so an older read can't win. */
let nowDrawn = 0;

async function showNow() {
  const mine = ++nowDrawn;
  const [state, settings] = await Promise.all([loadCoreState(), loadSettings()]);
  if (mine !== nowDrawn) return;
  const now = Date.now();
  drawNow($('#now'), state, settings, now, limitHooks);
  clearTimeout(nextChange);
  const at = readoutChangesAt(state, settings, now);
  if (at) nextChange = setTimeout(showNow, at - now + 50);
}

async function showHistory() {
  const [history, settings] = await Promise.all([loadHistory(), loadSettings()]);
  drawHistory($('#history'), history, settings.sites, Date.now());
  /** @type {HTMLButtonElement} */ ($('#clear-history')).disabled = Object.keys(history).length === 0;
  $('#history-status').textContent = Object.keys(history).length ? 'daily counts, 30 days' : 'nothing kept';
}

// ── what does it say ─────────────────────────────────────────────────────

/** What was last shown in the box, to save only a real change on leaving it. */
let wordsShown = '';

async function showWords() {
  const sources = await readWordsSources();
  const edits = sources.find((s) => s.source === 'edits')?.text;
  const { words, from } = mergeWords(sources);
  const label = { edits: 'saved here', local: 'words.local.txt', default: 'default words' };
  $('#groups').replaceChildren(
    ...GROUPS.map((g) => {
      const lines = words[g] ?? [];
      const li = el('li', 'group');
      li.dataset.group = g;
      const head = el('span', 'group-head');
      head.append(el('b', '', g), el('span', `from ${from[g] ?? 'missing'}`, from[g] ? label[from[g]] : 'missing'));
      const preview = el('span', 'preview', lines[0] ?? '');
      if (lines.length > 1) preview.append(el('span', 'more', ` +${lines.length - 1} more`));
      li.append(head, preview);
      return li;
    }),
  );
  const box = /** @type {HTMLTextAreaElement} */ ($('#words'));
  wordsShown = edits ?? formatWords(words);
  if (box !== document.activeElement) box.value = wordsShown;
  /** @type {HTMLButtonElement} */ ($('#revert-words')).disabled = edits == null;
}

async function saveWordsOnLeave() {
  const text = /** @type {HTMLTextAreaElement} */ ($('#words')).value;
  if (text === wordsShown) return;
  await saveWordsEdits(text);
  await showWords();
  saved();
}

async function revertWords() {
  await forgetWordsEdits();
  await showWords();
  saved('using words.local.txt, then the default words');
}

// ── where does it watch ──────────────────────────────────────────────────

async function showSites() {
  const settings = await loadSettings();
  const list = $('#sites');
  // Drawn again only when the list itself changes, not on every setting.
  if ([...list.children].map((li) => /** @type {HTMLElement} */ (li).dataset.site).join(' ') === settings.sites.join(' ')) return;
  const hadFocus = list.contains(document.activeElement);
  list.replaceChildren(
    ...settings.sites.map((site) => {
      const li = el('li', 'site-line');
      li.dataset.site = site;
      const off = el('button', 'btn warn small', 'Stop watching');
      off.setAttribute('aria-label', `Stop watching ${site}`);
      off.addEventListener('click', () => stopWatching(site));
      li.append(el('span', 'name', site), off);
      return li;
    }),
  );
  // The button pressed has gone with its site: focus goes on to adding one.
  if (hadFocus) $('#new-site').focus();
}

/** @param {SubmitEvent} e */
async function watchSite(e) {
  e.preventDefault();
  const input = /** @type {HTMLInputElement} */ ($('#new-site'));
  const [site] = normalizeSites([input.value]);
  if (!site) return saved('not a site');
  // Ask before any other await, while the press still counts as a gesture.
  const ok = await chrome.permissions.request({ origins: originsFor(site) }).catch(() => false);
  if (!ok) return saved(`not allowed, so not watched: ${site}`);
  try {
    await changeSettings((s) => ({ ...s, sites: s.sites.includes(site) ? s.sites : [...s.sites, site] }));
    input.value = '';
  } catch {
    // "not saved" is already showing.
  }
}

/** @param {string} site */
async function stopWatching(site) {
  const settings = await loadSettings();
  // Give the permission back, unless the extension holds it from install.
  const required = chrome.runtime.getManifest().host_permissions ?? [];
  try {
    await changeSettings((s) => ({ ...s, sites: s.sites.filter((x) => x !== site) }));
  } catch {
    return; // still watched; "not saved" is showing
  }
  if (settings.sites.includes(site)) {
    const optional = originsFor(site).filter((o) => !required.includes(o));
    if (optional.length) await chrome.permissions.remove({ origins: optional }).catch(() => false);
  }
}

// ── what does it keep ────────────────────────────────────────────────────

async function showJournal() {
  const journal = await loadJournal();
  $('#journal-status').textContent = journal.length === 1 ? '1 line kept' : `${journal.length} lines kept`;
  /** @type {HTMLButtonElement} */ ($('#export-journal')).disabled = journal.length === 0;
  /** @type {HTMLButtonElement} */ ($('#clear-journal')).disabled = journal.length === 0;
}

async function exportJournal() {
  const journal = await loadJournal();
  const text = journal.map((j) => `${new Date(j.at).toLocaleString()}\n${j.line}\n`).join('\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `journal-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function askClearJournal() {
  if (!confirm('Clear every journal line kept in this browser?')) return;
  await clearJournal();
  await showJournal();
  saved('journal cleared');
}

async function askClearHistory() {
  if (!confirm('Clear the daily tallies kept in this browser?')) return;
  // Through the worker, so the clear can't land between its read and write of the tally.
  await chrome.runtime.sendMessage({ type: MESSAGE.clearHistory });
  saved('history cleared');
}

/** Activity changes with nearly every event: redraw its line at most every two seconds. */
let activityLater = 0;
function showActivitySoon() {
  if (!activityLater) activityLater = setTimeout(() => ((activityLater = 0), showActivity()), 2000);
}

async function showActivity() {
  const days = Object.values(await loadActivity());
  const events = days.reduce((n, d) => n + d.events.length, 0);
  $('#activity-status').textContent = events ? `${events} ${events === 1 ? 'event' : 'events'}, ${days.length} ${days.length === 1 ? 'day' : 'days'}` : 'nothing kept';
  /** @type {HTMLButtonElement} */ ($('#export-activity')).disabled = events === 0;
  /** @type {HTMLButtonElement} */ ($('#clear-activity')).disabled = events === 0;
}

/** One JSON file: the activity, with the settings and history to read it by. Never the journal. */
async function exportActivity() {
  const [activity, settings, history] = await Promise.all([loadActivity(), loadSettings(), loadHistory()]);
  const file = activityExport({ activity, settings, history, now: Date.now() });
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `activity-${dayOf(Date.now())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function askClearActivity() {
  if (!confirm('Clear the activity kept in this browser?')) return;
  // Through the worker, as History's clear is.
  await chrome.runtime.sendMessage({ type: MESSAGE.clearActivity });
  await showActivity();
  saved('activity cleared');
}

// ── wire up ──────────────────────────────────────────────────────────────

$('#add-site').addEventListener('submit', (e) => watchSite(/** @type {SubmitEvent} */ (e)));
$('#words').addEventListener('blur', saveWordsOnLeave);
// Closing the tab or reloading may never blur the box: save then too.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveWordsOnLeave();
});
$('#revert-words').addEventListener('click', revertWords);
$('#export-journal').addEventListener('click', exportJournal);
$('#clear-journal').addEventListener('click', askClearJournal);
$('#clear-history').addEventListener('click', askClearHistory);
$('#export-activity').addEventListener('click', exportActivity);
$('#clear-activity').addEventListener('click', askClearActivity);
onStoreChange((changes) => {
  if (changes.journal) showJournal();
  if (changes.signals || changes.rungs || changes.chosenUntil || changes.tabs || changes.settings) showNow();
  if (changes.history || changes.settings) showHistory();
  if (changes.settings) showSites();
  if (changes.words) showWords();
  if (activityChanged(changes)) showActivitySoon();
});
// Time moves the readout (returns roll off, a rest arrives) without a
// storage change; coming back to the page redraws it.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') Promise.all([showNow(), showHistory()]);
});

await Promise.all([initSettings(), showWords(), showSites(), showJournal(), showNow(), showHistory(), showActivity()]);
