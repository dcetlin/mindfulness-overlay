// The shell's memory: chrome.storage, under the vocabulary's names.
//
//   storage.local    settings, signals, rungs, chosenUntil, rotation, words, journal
//   storage.session  tabs (where each watched tab is), pageSalt (cleared when the browser closes)
//
// The service worker can stop between any two events, so nothing lives in a
// variable that matters after the event that set it.

import { normalizeSettings } from '../core/vocabulary.js';
import { readState } from '../core/attention.js';

/** @typedef {import('../core/attention.js').AttentionState} AttentionState */
/** @typedef {import('../core/vocabulary.js').Settings} Settings */

/** @returns {Promise<Settings>} */
export async function loadSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return normalizeSettings(settings);
}

/** @returns {Promise<AttentionState>} */
export async function loadAttention() {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['signals', 'rungs', 'chosenUntil']),
    chrome.storage.session.get('tabs'),
  ]);
  return readState({ ...local, tabs: session.tabs });
}

/** @param {AttentionState} state */
export async function saveAttention(state) {
  const { tabs, ...rest } = state;
  await Promise.all([chrome.storage.local.set(rest), chrome.storage.session.set({ tabs })]);
}

/**
 * A random salt for page keys, made once per browser session.
 * @returns {Promise<string>}
 */
export async function pageSalt() {
  const { pageSalt: salt } = await chrome.storage.session.get('pageSalt');
  if (typeof salt === 'string') return salt;
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await chrome.storage.session.set({ pageSalt: fresh });
  return fresh;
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
