// The options page: settings, watched sites, words and the journal. Every
// setting saves as it changes; sites and words save on their buttons.

import { DEFAULT_SETTINGS, BOUNDS } from '../../core/settings.js';
import { normalizeSites } from '../../core/sighting.js';
import { mergeWords, formatWords, GROUPS } from '../../core/words.js';
import { readWordsSources } from '../words.js';
import { originsFor } from '../sites.js';
import {
  loadSettings, saveSettings, saveWordsEdits, forgetWordsEdits, loadJournal, clearJournal, loadCoreState, loadHistory,
  onStoreChange,
} from '../store.js';
import { MESSAGE } from '../../core/cue.js';
import { readoutChangesAt } from '../../core/readout.js';
import { drawNow } from './now-panel.js';
import { drawHistory } from './history-strip.js';
import { drawLimits } from './limits-panel.js';

/** @typedef {import('../../core/settings.js').Settings} Settings */

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

/** @param {string} id @param {string} text @param {boolean} [bad] */
function status(id, text, bad = false) {
  const el = $(id);
  el.textContent = text;
  el.classList.toggle('bad', bad);
}

// ── settings ─────────────────────────────────────────────────────────────

/** @param {Settings} s @param {string} path */
const getPath = (s, path) => path.split('.').reduce((o, k) => o?.[k], /** @type {any} */ (s));
/** @param {any} s @param {string} path @param {unknown} value */
function setPath(s, path, value) {
  const keys = path.split('.');
  const lastKey = /** @type {string} */ (keys.pop());
  keys.reduce((o, k) => o[k], s)[lastKey] = value;
}

function showOutput(name, value) {
  const out = document.querySelector(`output[data-for="${name}"]`);
  if (out) out.textContent = `${value}${out.getAttribute('data-unit') ? ' ' + out.getAttribute('data-unit') : ''}`;
}

// One change at a time, so two quick changes can't each load the old
// settings and overwrite the other.
let saving = Promise.resolve();

async function initSettings() {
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
      saving = saving.then(async () => {
        const current = await loadSettings();
        setPath(current, input.name, value);
        await saveSettings(current);
      });
    });
  }
  /** @type {HTMLTextAreaElement} */ ($('#sites')).value = settings.sites.join('\n');
}

// ── limits, per site ─────────────────────────────────────────────────────

/** Change the stored settings, one change at a time. @param {(s: Settings) => Settings} fn */
function changeSettings(fn) {
  saving = saving.then(async () => saveSettings(fn(await loadSettings())));
}

const limitsHooks = {
  /** @param {string} site @param {import('../../core/vocabulary.js').Signal} signal @param {number} value */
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

/** Only the latest of overlapping redraws draws, so an older read can't win. */
let limitsDrawn = 0;
async function showLimits() {
  const mine = ++limitsDrawn;
  const settings = await loadSettings();
  if (mine === limitsDrawn) drawLimits($('#limits'), settings, limitsHooks);
}

// ── watched sites ────────────────────────────────────────────────────────

async function saveSites() {
  const typed = normalizeSites(/** @type {HTMLTextAreaElement} */ ($('#sites')).value.split(/\s+/));
  // Ask before any other await, while the click still counts as a gesture.
  // Sites already granted pass without a prompt.
  const ok = typed.length ? await chrome.permissions.request({ origins: typed.flatMap(originsFor) }).catch(() => false) : true;
  let granted = typed;
  if (!ok) {
    granted = [];
    for (const site of typed) {
      if (await chrome.permissions.contains({ origins: originsFor(site) })) granted.push(site);
    }
  }
  /** @type {string[]} */
  let removed = [];
  // In the same queue as every other change, so a slider moved meanwhile isn't lost.
  changeSettings((s) => {
    removed = s.sites.filter((site) => !granted.includes(site) && !DEFAULT_SETTINGS.sites.includes(site));
    return { ...s, sites: granted };
  });
  await saving;
  // Give back optional permissions for sites taken off the list.
  if (removed.length) await chrome.permissions.remove({ origins: removed.flatMap(originsFor) }).catch(() => false);
  /** @type {HTMLTextAreaElement} */ ($('#sites')).value = granted.join('\n');
  const skipped = typed.filter((s) => !granted.includes(s));
  status('#sites-status', skipped.length ? `Not allowed, so not watched: ${skipped.join(', ')}` : 'Saved.', skipped.length > 0);
}

// ── words ────────────────────────────────────────────────────────────────

async function showWords() {
  const sources = await readWordsSources();
  const edits = sources.find((s) => s.source === 'edits')?.text;
  const { words, from } = mergeWords(sources);
  /** @type {HTMLTextAreaElement} */ ($('#words')).value = edits ?? formatWords(words);
  const label = { edits: 'saved here', local: 'words.local.txt', default: 'default words' };
  $('#sources').replaceChildren(
    ...GROUPS.map((g) => {
      const span = document.createElement('span');
      span.className = from[g] ?? '';
      span.textContent = `${g}: ${from[g] ? label[from[g]] : 'missing'}`;
      return span;
    }),
  );
  /** @type {HTMLButtonElement} */ ($('#revert-words')).disabled = edits == null;
}

async function saveWords() {
  const text = /** @type {HTMLTextAreaElement} */ ($('#words')).value;
  await saveWordsEdits(text);
  await showWords();
  status('#words-status', 'Saved.');
}

async function revertWords() {
  await forgetWordsEdits();
  await showWords();
  status('#words-status', 'Using words.local.txt, then the default words.');
}

// ── journal ──────────────────────────────────────────────────────────────

async function showJournal() {
  const journal = await loadJournal();
  status('#journal-status', journal.length === 1 ? '1 line kept.' : `${journal.length} lines kept.`);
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
}

// ── now and history ──────────────────────────────────────────────────────

/** One timer, to the next moment the readout changes on its own; not a poll. */
let nextChange = 0;

async function showNow() {
  const [state, settings] = await Promise.all([loadCoreState(), loadSettings()]);
  const now = Date.now();
  drawNow($('#now'), state, settings, now);
  clearTimeout(nextChange);
  const at = readoutChangesAt(state, settings, now);
  if (at) nextChange = setTimeout(showNow, at - now + 50);
}

async function showHistory() {
  const [history, settings] = await Promise.all([loadHistory(), loadSettings()]);
  drawHistory($('#history'), history, settings.sites, Date.now());
  /** @type {HTMLButtonElement} */ ($('#clear-history')).disabled = Object.keys(history).length === 0;
}

async function askClearHistory() {
  if (!confirm('Clear the daily tallies kept in this browser?')) return;
  // Through the worker, so the clear can't land between its read and write of the tally.
  await chrome.runtime.sendMessage({ type: MESSAGE.clearHistory });
  status('#history-status', 'Cleared.');
}

// ── wire up ──────────────────────────────────────────────────────────────

$('#save-sites').addEventListener('click', saveSites);
$('#save-words').addEventListener('click', saveWords);
$('#revert-words').addEventListener('click', revertWords);
$('#export-journal').addEventListener('click', exportJournal);
$('#clear-journal').addEventListener('click', askClearJournal);
$('#clear-history').addEventListener('click', askClearHistory);
onStoreChange((changes) => {
  if (changes.journal) showJournal();
  if (changes.signals || changes.rungs || changes.chosenUntil || changes.tabs || changes.settings) showNow();
  if (changes.history || changes.settings) showHistory();
  if (changes.settings) showLimits();
});
// Time moves the readout (returns roll off, a rest arrives) without a
// storage change; coming back to the page redraws it.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') Promise.all([showNow(), showHistory()]);
});

await Promise.all([initSettings(), showLimits(), showWords(), showJournal(), showNow(), showHistory()]);
