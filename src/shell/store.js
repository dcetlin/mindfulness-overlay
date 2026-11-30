// The shell's memory: chrome.storage, under the vocabulary's names. The only
// way into storage; nothing else in the extension calls chrome.storage.
//
//   storage.local    settings, signals, rungs, chosenUntil, rotation, words, journal, history
//   storage.session  tabs (where each watched tab is), pageSalt (cleared when the browser closes)
//
//   CoreState == signals + rungs + chosenUntil (local) + tabs (session)
//
// The service worker can stop between any two events, so nothing lives in a
// variable that matters after the event that set it.

import { normalizeSettings } from '../core/settings.js';
import { readState } from '../core/state.js';
import { readHistory } from '../core/history.js';

/** @typedef {import('../core/state.js').CoreState} CoreState */
/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('../core/history.js').History} History */
/** @typedef {{ at: number, line: string }} JournalLine */

const local = () => chrome.storage.local;
const session = () => chrome.storage.session;

// ── settings ─────────────────────────────────────────────────────────────

/** @returns {Promise<Settings>} */
export async function loadSettings() {
  const { settings } = await local().get('settings');
  return normalizeSettings(settings);
}

/** @param {Settings} settings */
export async function saveSettings(settings) {
  await local().set({ settings: normalizeSettings(settings) });
}

/**
 * Settings saved by v1 still hold one set of limits for every site: write
 * them back made whole, so that set becomes each site's own and its key goes.
 * Nothing happens to settings already in today's shape.
 */
export async function settleSettings() {
  const { settings } = await local().get('settings');
  if (settings && typeof settings === 'object' && 'limits' in settings) await local().set({ settings: normalizeSettings(settings) });
}

// ── core state ───────────────────────────────────────────────────────────

/** @returns {Promise<CoreState>} */
export async function loadCoreState() {
  const [l, s] = await Promise.all([local().get(['signals', 'rungs', 'chosenUntil']), session().get('tabs')]);
  return readState({ ...l, tabs: s.tabs });
}

/**
 * @param {CoreState} state
 * @param {History} [history]  the day's tally, saved in the same write as the signals it counts
 */
export async function saveCoreState(state, history) {
  const { tabs, ...rest } = state;
  await Promise.all([local().set(history ? { ...rest, history } : rest), session().set({ tabs })]);
}

/** When the chosen window ends (epoch ms), or 0. @returns {Promise<number>} */
export async function loadChosenUntil() {
  return readState(await local().get('chosenUntil')).chosenUntil;
}

// ── words ────────────────────────────────────────────────────────────────

/** Which line each words group used last. @returns {Promise<Record<string, number>>} */
export async function loadRotation() {
  const { rotation } = await local().get('rotation');
  return rotation && typeof rotation === 'object' ? rotation : {};
}

/** @param {Record<string, number>} rotation */
export async function saveRotation(rotation) {
  await local().set({ rotation });
}

/** Words saved on the options page, or null. @returns {Promise<string | null>} */
export async function loadWordsEdits() {
  const { words } = await local().get('words');
  return typeof words === 'string' ? words : null;
}

/** @param {string} text */
export async function saveWordsEdits(text) {
  await local().set({ words: text });
}

export async function forgetWordsEdits() {
  await local().remove('words');
}

// ── journal ──────────────────────────────────────────────────────────────

/** @returns {Promise<JournalLine[]>} */
export async function loadJournal() {
  const { journal } = await local().get('journal');
  return Array.isArray(journal) ? journal : [];
}

/** @param {JournalLine} entry */
export async function addJournalLine(entry) {
  await local().set({ journal: [...(await loadJournal()), entry] });
}

export async function clearJournal() {
  await local().remove('journal');
}

// ── history ──────────────────────────────────────────────────────────────

/** @returns {Promise<History>} */
export async function loadHistory() {
  const { history } = await local().get('history');
  return readHistory(history);
}

export async function clearHistory() {
  await local().remove('history');
}

// ── session ──────────────────────────────────────────────────────────────

/**
 * A random salt for page keys, made once per browser session.
 * @returns {Promise<string>}
 */
export async function pageSalt() {
  const { pageSalt: salt } = await session().get('pageSalt');
  if (typeof salt === 'string') return salt;
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await session().set({ pageSalt: fresh });
  return fresh;
}

// ── changes ──────────────────────────────────────────────────────────────

/**
 * Hear every change to stored keys, from either area, by key name (the two
 * areas share no keys).
 * @param {(changes: Record<string, chrome.storage.StorageChange>) => void} listener
 */
export function onStoreChange(listener) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' || area === 'session') listener(changes);
  });
}

/**
 * Run storage read-modify-write steps one at a time, so two events landing
 * together can't each read the same state and overwrite the other.
 * @returns {<T>(step: () => Promise<T>) => Promise<T | undefined>}
 */
export function serially() {
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  return (step) => {
    const run = tail.then(step).catch((err) => {
      console.error('[mindfulness-overlay]', err);
      return undefined;
    });
    tail = run;
    return run;
  };
}
