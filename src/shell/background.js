// The shell's center: the service worker. It adapts browser events to the
// core and the core's decisions back to tabs. The decisions (what counts,
// which rung is due, what a cue says) live in src/core; this file listens,
// loads, saves and sends. The messages it trades are named in core/cue.js.
//
//   tab URL changes ─┐                        ┌─> cue to the tab
//   page attention  ─┼─> sighting ─> core ────┤
//   minute alarm    ─┘                        └─> storage
//
// On an unpacked install it also keeps itself current with its folder
// (current.js): when the folder moves on, it reloads.
//
// Listeners are registered at the top level, so they survive the worker
// being stopped and woken. State lives in chrome.storage, reached only
// through store.js.

import { toSighting, pageKey } from '../core/sighting.js';
import { onTabPage, onTabAttention, onTick, onTabClosed, onPractice, onChosenWindow, onKeepWatching, rungDue, anyAttending } from '../core/state.js';
import { keptOf, emptySignals } from '../core/signals.js';
import { cueFor, MESSAGE } from '../core/cue.js';
import { mergeWords } from '../core/words.js';
import { tallyUpdate, tallyPractice, tallyWindow, tallyKeepWatching } from '../core/history.js';
import { PRACTICES } from '../core/vocabulary.js';
import { limitsFor } from '../core/settings.js';
import {
  loadSettings, settleSettings, loadCoreState, saveCoreState, loadRotation, saveRotation, addJournalLine, loadHistory, clearHistory,
  pageSalt, onStoreChange, serially,
} from './store.js';
import { readWordsSources } from './words.js';
import { registerSites } from './sites.js';
import { loaded, check, CURRENT_ALARM } from './current.js';

/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('../core/vocabulary.js').Rung} Rung */
/** @typedef {import('../core/vocabulary.js').Signal} Signal */
/** @typedef {import('../core/vocabulary.js').Practice} Practice */
/** @typedef {import('../core/state.js').CoreState} CoreState */
/** @typedef {import('../core/history.js').History} History */

const DWELL_ALARM = 'dwell';
const JOURNAL_LINE_MAX = 2000;
const step = serially();

// ── listeners ────────────────────────────────────────────────────────────

// Installed, updated or reloaded: settle what an older version saved, and
// re-register the page script, which also refreshes it in open watched tabs.
chrome.runtime.onInstalled.addListener(() => step(async () => {
  await settleSettings();
  await syncSites();
  await loaded();
}));
chrome.runtime.onStartup.addListener(() => step(async () => {
  await syncSites();
  await loaded();
}));
chrome.permissions.onAdded.addListener(() => step(syncSites));
chrome.permissions.onRemoved.addListener(() => step(syncSites));

onStoreChange((changes) => {
  if (changes.settings && sitesChanged(changes.settings)) step(syncSites);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) step(() => seePage(tabId, info.url));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  step(() => update((state, now) => ({ state: onTabClosed(state, tabId, now) })));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === DWELL_ALARM) step(tick);
  if (alarm.name === CURRENT_ALARM) step(check);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const tabId = sender.tab?.id;
  switch (message?.type) {
    case MESSAGE.attention:
      if (tabId != null && sender.url) step(() => attend(tabId, sender.url, !!message.attending));
      return false;
    case MESSAGE.practice:
      step(() => practice(message, tabId));
      return false;
    case MESSAGE.keepWatching:
      step(() => keepWatching(tabId));
      return false;
    case MESSAGE.chosenWindow:
      step(() => chooseWindow(message.minutes, tabId)).then(reply);
      return true;
    case MESSAGE.clearHistory: {
      // Only from the extension's own pages (the options page), never a content script.
      const ours = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false;
      if (ours) step(clearHistory).then(() => reply({}));
      return ours;
    }
    default:
      return false;
  }
});

// ── flows ────────────────────────────────────────────────────────────────

/** A watched tab changed page (including YouTube's and X's in-page navigation). */
async function seePage(tabId, url) {
  const settings = await loadSettings();
  const sighting = toSighting(url, settings.sites);
  const key = sighting ? pageKey(url, await pageSalt()) : '';
  await update((state, now) => {
    const r = onTabPage(state, tabId, sighting, key, now);
    return { state: r.state, due: r.site ? [[tabId, r.site]] : [] };
  }, settings);
}

/** The page script reports this tab gained or lost attention. */
async function attend(tabId, url, attending) {
  const settings = await loadSettings();
  const sighting = toSighting(url, settings.sites);
  const key = sighting ? pageKey(url, await pageSalt()) : '';
  await update((state, now) => {
    // The page's own report also tells us where it is, in case it beat the tab event.
    const paged = onTabPage(state, tabId, sighting, key, now);
    const r = onTabAttention(paged.state, tabId, attending, now);
    const site = r.site ?? paged.site;
    return { state: r.state, due: site ? [[tabId, site]] : [] };
  }, settings);
}

/** Every minute while some watched tab has attention: account dwell. */
async function tick() {
  const settings = await loadSettings();
  await update((state, now) => {
    const r = onTick(state, now);
    return { state: r.state, due: r.tabs.map((id) => [Number(id), r.state.tabs[id].site]) };
  }, settings);
}

/** A practice taken (or a pause passed): signals start over. */
async function practice(message, tabId) {
  if (!PRACTICES.includes(message.practice)) return;
  await update((state, now) => {
    const site = tabId != null ? state.tabs[tabId]?.site : undefined;
    return { state: onPractice(state), record: (history) => (site ? tallyPractice(history, site, message.practice, now) : history) };
  });
  if (message.practice === 'journal') await keepJournalLine(message.line);
  // Afterwards, close: the tab goes. (Step away after a pause is a walk.)
  if (tabId != null && (await loadSettings()).afterwards[/** @type {Practice} */ (message.practice)] === 'close') {
    await chrome.tabs.remove(tabId).catch(() => {});
  }
}

/** Keep watching, chosen on a veil: one more in the site's run, and in today's tally. */
async function keepWatching(tabId) {
  await update((state, now) => {
    const site = tabId != null ? state.tabs[tabId]?.site : undefined;
    if (!site) return { state };
    return { state: onKeepWatching(state, site, now), record: (history) => tallyKeepWatching(history, site, now) };
  });
}

/**
 * Back on purpose, or declared from the toolbar: quiet for the chosen window.
 * @param {number | undefined} minutes  0 ends a window early; default from settings
 * @param {number | undefined} tabId  the tab it was chosen on; none from the toolbar
 */
async function chooseWindow(minutes, tabId) {
  const settings = await loadSettings();
  const length = typeof minutes === 'number' ? minutes : settings.windowMinutes;
  let until = 0;
  await update((state, now) => {
    const next = onChosenWindow(state, now, length);
    until = next.chosenUntil;
    // From the toolbar there is no tab; from a tab the worker doesn't know, no site to count it on.
    const site = tabId == null ? null : state.tabs[tabId]?.site;
    const counted = length > 0 && site !== undefined;
    return { state: next, record: (history) => (counted ? tallyWindow(history, site ?? null, now) : history) };
  });
  return { chosenUntil: until };
}

// ── plumbing ─────────────────────────────────────────────────────────────

/**
 * Load the core state, apply one change, find any rungs now due, save it
 * and the day's tally, and keep the dwell alarm running only while
 * something has attention. A change that leaves the state as it was (a tab
 * that was never watched closing, say) writes nothing to storage.
 * @param {(state: CoreState, now: number) => {
 *   state: CoreState,
 *   due?: Array<[number, string]>,
 *   record?: (history: History) => History,
 * }} change  `record` tallies a fact the state alone doesn't show (a practice, a window)
 * @param {Settings} [known]
 */
async function update(change, known) {
  const now = Date.now();
  const before = await loadCoreState();
  let { state, due = [], record } = change(before, now);
  // Unchanged state writes nothing, but the alarm still follows it: after a
  // browser restart an old alarm can outlive the session's tabs.
  if (state === before && !due.length) return keepDwellAlarm(anyAttending(state));
  /** @type {Array<{ tabId: number, site: string, rung: Rung, signal: Signal, value: number, kept: number }>} */
  const cues = [];
  const settings = due.length ? known ?? (await loadSettings()) : null;
  for (const [tabId, site] of due) {
    const d = rungDue(state, site, limitsFor(/** @type {Settings} */ (settings), site), now);
    state = d.state;
    if (d.show) cues.push({ tabId, site, rung: d.show, signal: d.signal, value: d.value, kept: keptOf(state.signals[site] ?? emptySignals(), now) });
  }
  const history = await loadHistory();
  let next = tallyUpdate(history, { before, after: state, shown: cues, now });
  if (record) next = record(next);
  await saveCoreState(state, next !== history ? next : undefined);
  for (const { tabId, rung, signal, value, kept } of cues) await sendCue(tabId, { rung, signal, value, kept }, /** @type {Settings} */ (settings));
  await keepDwellAlarm(anyAttending(state));
}

/**
 * @param {number} tabId
 * @param {{ rung: Rung, signal: Signal, value: number, kept: number }} due  kept: the site's Keep watchings this run
 * @param {Settings} settings
 */
async function sendCue(tabId, { rung, signal, value, kept }, settings) {
  const words = mergeWords(await readWordsSources()).words;
  const { cue, rotation } = cueFor({ rung, signal, value, kept, words, rotation: await loadRotation(), settings });
  await saveRotation(rotation);
  /** @type {import('../core/cue.js').Message} */
  const message = { type: MESSAGE.cue, cue };
  await chrome.tabs.sendMessage(tabId, message).catch(() => {});
}

/** @param {boolean} on */
async function keepDwellAlarm(on) {
  const existing = await chrome.alarms.get(DWELL_ALARM);
  if (on && !existing) await chrome.alarms.create(DWELL_ALARM, { periodInMinutes: 1 });
  if (!on && existing) await chrome.alarms.clear(DWELL_ALARM);
}

/** @param {unknown} line */
async function keepJournalLine(line) {
  const text = typeof line === 'string' ? line.trim().slice(0, JOURNAL_LINE_MAX) : '';
  if (!text) return;
  await addJournalLine({ at: Date.now(), line: text });
}

async function syncSites() {
  const settings = await loadSettings();
  await registerSites(settings.sites);
}

/** @param {chrome.storage.StorageChange} change */
function sitesChanged(change) {
  return JSON.stringify(change.oldValue?.sites ?? null) !== JSON.stringify(change.newValue?.sites ?? null);
}
