// The options page: settings, watched sites, words and the journal. Every
// setting saves as it changes; sites and words save on their buttons.

import { normalizeSettings, normalizeSites, DEFAULT_SETTINGS, BOUNDS } from '../core/vocabulary.js';
import { originFor } from '../core/sighting.js';
import { mergeWords, formatWords, GROUPS } from '../core/words.js';
import { readWordsSources } from '../shell/words.js';

/** @typedef {import('../core/vocabulary.js').Settings} Settings */

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

/** @returns {Promise<Settings>} */
async function load() {
  const { settings } = await chrome.storage.local.get('settings');
  return normalizeSettings(settings);
}

/** @param {Settings} settings */
async function save(settings) {
  await chrome.storage.local.set({ settings: normalizeSettings(settings) });
}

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
  const settings = await load();
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[name]'))) {
    const value = getPath(settings, input.name);
    if (input.type === 'range') {
      // One set of bounds, shared with the core's validation.
      const [min, max] = BOUNDS[/** @type {keyof typeof BOUNDS} */ (input.name.replace('limits.', ''))];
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
        const current = await load();
        setPath(current, input.name, value);
        await save(current);
      });
    });
  }
  /** @type {HTMLTextAreaElement} */ ($('#sites')).value = settings.sites.join('\n');
}

// ── watched sites ────────────────────────────────────────────────────────

async function saveSites() {
  const typed = normalizeSites(/** @type {HTMLTextAreaElement} */ ($('#sites')).value.split(/\s+/));
  // Ask before any other await, while the click still counts as a gesture.
  // Sites already granted pass without a prompt.
  const ok = typed.length ? await chrome.permissions.request({ origins: typed.map(originFor) }).catch(() => false) : true;
  let granted = typed;
  if (!ok) {
    granted = [];
    for (const site of typed) {
      if (await chrome.permissions.contains({ origins: [originFor(site)] })) granted.push(site);
    }
  }
  const current = await load();
  // Give back optional permissions for sites taken off the list.
  const removed = current.sites.filter((s) => !granted.includes(s) && !DEFAULT_SETTINGS.sites.includes(s));
  if (removed.length) await chrome.permissions.remove({ origins: removed.map(originFor) }).catch(() => false);
  await save({ ...current, sites: granted });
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
  const label = { edits: 'saved here', local: 'words.local.txt', default: 'placeholder' };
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
  await chrome.storage.local.set({ words: text });
  await showWords();
  status('#words-status', 'Saved.');
}

async function revertWords() {
  await chrome.storage.local.remove('words');
  await showWords();
  status('#words-status', 'Using words.local.txt, then the placeholders.');
}

// ── journal ──────────────────────────────────────────────────────────────

async function showJournal() {
  const { journal = [] } = await chrome.storage.local.get('journal');
  status('#journal-status', journal.length === 1 ? '1 line kept.' : `${journal.length} lines kept.`);
  /** @type {HTMLButtonElement} */ ($('#export-journal')).disabled = journal.length === 0;
  /** @type {HTMLButtonElement} */ ($('#clear-journal')).disabled = journal.length === 0;
}

async function exportJournal() {
  const { journal = [] } = await chrome.storage.local.get('journal');
  const text = journal.map((j) => `${new Date(j.at).toLocaleString()}\n${j.line}\n`).join('\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `journal-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function clearJournal() {
  if (!confirm('Clear every journal line kept in this browser?')) return;
  await chrome.storage.local.remove('journal');
  await showJournal();
}

// ── wire up ──────────────────────────────────────────────────────────────

$('#save-sites').addEventListener('click', saveSites);
$('#save-words').addEventListener('click', saveWords);
$('#revert-words').addEventListener('click', revertWords);
$('#export-journal').addEventListener('click', exportJournal);
$('#clear-journal').addEventListener('click', clearJournal);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.journal) showJournal();
});

await Promise.all([initSettings(), showWords(), showJournal()]);
