// The shell's memory: chrome.storage, under the vocabulary's names. The only
// way into storage; nothing else in the extension calls chrome.storage.
//
//   storage.local    settings, signals, rungs, chosenUntil, owed, rotation, words, journal, history,
//                    activity (one key a day, activity:YYYY-MM-DD), and the session carried
//                    across a self-reload, for a moment
//   storage.session  tabs (where each watched tab is), pageSalt, the loaded stamp (cleared when the browser closes)
//
//   CoreState == signals + rungs + chosenUntil + owed (local) + tabs (session)
//
// The service worker can stop between any two events, so nothing lives in a
// variable that matters after the event that set it.

import { normalizeSettings } from '../core/settings.js';
import { readState, withoutCovers } from '../core/state.js';
import { readHistory, dayOf, lastDays, KEEP_DAYS } from '../core/history.js';
import { addToDay, readDay } from '../core/activity.js';

/** @typedef {import('../core/state.js').CoreState} CoreState */
/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('../core/history.js').History} History */
/** @typedef {{ at: number, line: string }} JournalLine */
/** @typedef {import('../core/activity.js').ActivityEvent} ActivityEvent */
/** @typedef {import('../core/activity.js').ActivityDay} ActivityDay */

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
  const [l, s] = await Promise.all([local().get(['signals', 'rungs', 'chosenUntil', 'owed']), session().get('tabs')]);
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

// ── activity ─────────────────────────────────────────────────────────────

/** Each day's activity has its own key, so a write touches only today's. */
const ACTIVITY = 'activity:';

/**
 * Add events to their days. The first write of a day drops days past
 * KEEP_DAYS, so the log is pruned as it is written.
 * @param {ActivityEvent[]} events
 * @param {number} now
 */
export async function addActivity(events, now) {
  if (!events.length) return;
  /** @type {Record<string, ActivityEvent[]>} */
  const byDay = {};
  for (const e of events) (byDay[ACTIVITY + dayOf(e.at)] ??= []).push(e);
  const stored = await local().get(Object.keys(byDay));
  if (Object.keys(byDay).some((key) => !(key in stored))) await pruneActivity(now);
  /** @type {Record<string, ActivityDay>} */
  const write = {};
  for (const [key, list] of Object.entries(byDay)) write[key] = addToDay(stored[key] && readDay(stored[key]), list);
  await local().set(write);
}

/** @param {number} now */
async function pruneActivity(now) {
  const oldest = ACTIVITY + lastDays(now, KEEP_DAYS)[0];
  const old = Object.keys(await local().get(null)).filter((key) => key.startsWith(ACTIVITY) && key < oldest);
  if (old.length) await local().remove(old);
}

/**
 * Every day of activity kept, oldest first.
 * @returns {Promise<Record<string, ActivityDay>>} by day, "YYYY-MM-DD"
 */
export async function loadActivity() {
  const all = await local().get(null);
  return Object.fromEntries(Object.keys(all).filter((key) => key.startsWith(ACTIVITY)).sort()
    .map((key) => [key.slice(ACTIVITY.length), readDay(all[key])]));
}

/** Did any day of activity change? @param {Record<string, unknown>} changes  from onStoreChange */
export function activityChanged(changes) {
  return Object.keys(changes).some((key) => key.startsWith(ACTIVITY));
}

export async function clearActivity() {
  const keys = Object.keys(await local().get(null)).filter((key) => key.startsWith(ACTIVITY));
  if (keys.length) await local().remove(keys);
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

/**
 * The folder's stamp when this copy of the code loaded (core/stamp.js):
 * undefined if none was noted since the browser started, null if the folder
 * had none to read.
 * @returns {Promise<string | null | undefined>}
 */
export async function loadLoadedStamp() {
  const { stamp } = await session().get('stamp');
  return typeof stamp === 'string' || stamp === null ? stamp : undefined;
}

/** @param {string | null} stamp */
export async function saveLoadedStamp(stamp) {
  await session().set({ stamp });
}

/** How long a carried session stays good: a reload takes a second or two. */
const CARRY_MS = 60_000;

/**
 * Just before the extension reloads itself: a reload clears storage.session,
 * so hand what it holds (where each tab is, the page salt) to the next copy,
 * through storage.local. Without it every open watched tab would count its
 * page again.
 */
export async function carrySession() {
  await local().set({ carried: { at: Date.now(), session: await session().get(null) } });
}

/**
 * The next copy takes what was carried, once, if it was carried just now.
 * Every overlay left its page with the old copy, so no tab shows a rung.
 */
export async function takeCarried() {
  const { carried } = await local().get('carried');
  if (!carried) return;
  await local().remove('carried');
  const fresh = typeof carried.at === 'number' && Date.now() - carried.at < CARRY_MS;
  if (!fresh || !carried.session || typeof carried.session !== 'object') return;
  const { tabs } = carried.session;
  await session().set(tabs && typeof tabs === 'object' ? { ...carried.session, tabs: withoutCovers(tabs) } : carried.session);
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
