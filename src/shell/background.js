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
import { onTabPage, onTabAttention, onTick, onTabClosed, onPractice, onChosenWindow, onKeepWatching, rungDue, owedDue, forgetRested, onRungShown, onRungMissed, onFreshPage, anyAttending } from '../core/state.js';
import { keptOf, emptySignals } from '../core/signals.js';
import { cueFor, MESSAGE } from '../core/cue.js';
import { mergeWords } from '../core/words.js';
import { tallyUpdate, tallyPractice, tallyWindow, tallyKeepWatching } from '../core/history.js';
import { eventsOf, scrollEvent, scrolledOn } from '../core/activity.js';
import { PRACTICES } from '../core/vocabulary.js';
import { limitsFor } from '../core/settings.js';
import { obsidianUri, toObsidian } from '../core/obsidian.js';
import {
  loadSettings, settleSettings, loadCoreState, saveCoreState, loadRotation, saveRotation, addJournalLine, loadHistory, clearHistory,
  addActivity, clearActivity, pageSalt, onStoreChange, serially,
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
  // An address handed to an app (Open in Obsidian) is not a page the tab went to.
  if (info.url && !toObsidian(info.url)) step(() => seePage(tabId, info.url));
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
      if (tabId != null && sender.url) step(() => attend(tabId, sender.url, !!message.attending, message.fresh === true));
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
    case MESSAGE.scroll:
      if (tabId != null) step(() => scrolled(tabId, message.screens, message.ms));
      return false;
    case MESSAGE.clearHistory:
    case MESSAGE.clearActivity: {
      // Only from the extension's own pages (the options page), never a content script.
      const ours = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false;
      if (ours) step(message.type === MESSAGE.clearHistory ? clearHistory : clearActivity).then(() => reply({}));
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

/**
 * The page script reports this tab gained or lost attention.
 * @param {number} tabId
 * @param {string} url
 * @param {boolean} attending
 * @param {boolean} fresh  its first report: the page script has just started
 */
async function attend(tabId, url, attending, fresh) {
  const settings = await loadSettings();
  const sighting = toSighting(url, settings.sites);
  const key = sighting ? pageKey(url, await pageSalt()) : '';
  await update((state, now) => {
    // The page's own report says where it is only for a tab not yet known (it
    // beat the tab event). Its sender's address is the one the page loaded
    // with, not where in-page navigation has taken it since, so for a known
    // tab it would count a page that isn't new.
    const known = !!state.tabs[tabId];
    const paged = known ? { state: fresh ? onFreshPage(state, tabId, now) : state, site: null } : onTabPage(state, tabId, sighting, key, now);
    const r = onTabAttention(paged.state, tabId, attending, now);
    // A fresh page in front of you is due now: a rung meant for it may have
    // come before its script could draw it.
    const site = r.site ?? paged.site ?? (known && fresh && attending ? r.state.tabs[tabId]?.site ?? null : null);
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
  const journal = message.practice === 'journal';
  const line = journal ? journalLine(message.line) : '';
  // Open in Obsidian goes first, ahead of the slower writes, and isn't waited
  // on. Chrome hands the address to the app; the tab stays on its page.
  const opened = journal && message.openIn === 'obsidian' && tabId != null;
  if (opened) {
    const { obsidianVault } = await loadSettings();
    void chrome.tabs.update(tabId, { url: obsidianUri({ vault: obsidianVault, line }) }).catch(() => {});
  }
  await update((state, now) => {
    const site = tabId != null ? state.tabs[tabId]?.site : undefined;
    return {
      state: onPractice(state),
      record: (history) => (site ? tallyPractice(history, site, message.practice, now) : history),
      answer: { tabId: tabId ?? null, how: message.practice, ...(message.practice === 'breath' && message.latched === true ? { latched: true } : {}) },
    };
  });
  if (line) await addJournalLine({ at: Date.now(), line });
  // Afterwards, close: the tab goes. (Step away after a pause is a walk.) Not
  // when it just opened Obsidian: closing it could take Chrome's "Open
  // Obsidian?" with it, so it waits under its leave card until you're back.
  if (tabId != null && !opened && (await loadSettings()).afterwards[/** @type {Practice} */ (message.practice)] === 'close') {
    await chrome.tabs.remove(tabId).catch(() => {});
  }
}

/** Keep watching, chosen on a veil: one more in the site's run, and in today's tally. */
async function keepWatching(tabId) {
  await update((state, now) => {
    const site = tabId != null ? state.tabs[tabId]?.site : undefined;
    if (!site) return { state };
    return { state: onKeepWatching(state, site, now), record: (history) => tallyKeepWatching(history, site, now), answer: { tabId, how: 'kept' } };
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
    return {
      state: next,
      record: (history) => (counted ? tallyWindow(history, site ?? null, now) : history),
      answer: length > 0 ? { tabId: tabId ?? null, how: 'chosen' } : null,
    };
  });
  return { chosenUntil: until };
}

/**
 * Screen-heights scrolled, which the page counts only while it has
 * attention: logged only for a feed page (the kind of page is known here,
 * not there).
 * @param {number} tabId
 * @param {unknown} screens
 * @param {unknown} ms  over how long
 */
async function scrolled(tabId, screens, ms) {
  const now = Date.now();
  const tab = (await loadCoreState()).tabs[tabId];
  // The page counted it only while it had attention; its last report may land
  // just after another tab took attention from it, so attention isn't checked here.
  if (!tab || scrolledOn(tab, now) !== 'feed') return;
  const event = scrollEvent(tab.site, screens, ms, now);
  if (event) await logActivity([event], now);
}

// ── plumbing ─────────────────────────────────────────────────────────────

/**
 * Load the core state, apply one change, find any rungs now due, show them,
 * save the state and the day's tally, and keep the dwell alarm running only
 * while something has attention. A change that leaves the state as it was (a
 * tab that was never watched closing, say) writes nothing to storage.
 *
 * A rung owed governs while it lasts: on every tab in front of you it opens
 * one step higher, and the site's own drift brings nothing. A rung counts as
 * shown (in the state's `up` and the tally) only once a page has drawn it: a
 * page still loading can't, and is sent it again at its next event, its
 * attention arriving or the minute's tick.
 * @param {(state: CoreState, now: number) => {
 *   state: CoreState,
 *   due?: Array<[number, string]>,
 *   record?: (history: History) => History,
 *   answer?: import('../core/activity.js').AnswerTaken | null,
 * }} change  `record` tallies a fact the state alone doesn't show (a practice, a window);
 *   `answer` says the change answered a rung, and how, for the activity log
 * @param {Settings} [known]
 */
async function update(change, known) {
  const now = Date.now();
  const before = await loadCoreState();
  let { state, due = [], record, answer = null } = change(before, now);
  state = forgetRested(before, state, now);
  // Newly owed: every tab in front of you is due for it now.
  if (state.owed && state.owed !== before.owed) {
    for (const [id, tab] of Object.entries(state.tabs)) {
      if (tab.since != null && !due.some(([t]) => String(t) === id)) due = [...due, [Number(id), tab.site]];
    }
  }
  // What the change itself did, before any rung is drawn: the activity log reads it.
  const changed = state;
  // Unchanged state writes nothing, but the alarm still follows it: after a
  // browser restart an old alarm can outlive the session's tabs.
  if (state === before && !due.length) return keepDwellAlarm(anyAttending(state));
  /** @type {Due[]} */
  const cues = [];
  const settings = due.length ? known ?? (await loadSettings()) : null;
  for (const [tabId, site] of due) {
    const o = owedDue(state, tabId, now);
    state = o.state;
    if (o.governs) {
      if (o.show) cues.push({ tabId, site, rung: o.show, signal: null, value: null, kept: 0, owed: o.owed, memory: undefined });
      continue;
    }
    const memory = state.rungs[site];
    const d = rungDue(state, site, limitsFor(/** @type {Settings} */ (settings), site), now);
    state = d.state;
    if (d.show) cues.push({ tabId, site, rung: d.show, signal: d.signal, value: d.value, kept: keptOf(state.signals[site] ?? emptySignals(), now), owed: null, memory });
  }
  const shown = [];
  for (const cue of cues) {
    // A send that fails outright is a page not ready: the change itself still saves.
    const { shown: drawn, ready } = await sendCue(cue, /** @type {Settings} */ (settings)).catch(() => ({ shown: false, ready: false }));
    if (!drawn) {
      // No page to draw it yet: let it come again. A page busy with a card keeps it remembered.
      if (!ready && !cue.owed) state = onRungMissed(state, cue.site, cue.memory);
      continue;
    }
    shown.push(cue);
    state = onRungShown(state, cue.tabId, cue.rung, now);
  }
  const history = await loadHistory();
  let next = tallyUpdate(history, { before, after: state, shown, now });
  if (record) next = record(next);
  await saveCoreState(state, next !== history ? next : undefined);
  await keepDwellAlarm(anyAttending(state));
  await logActivity(eventsOf({ before, after: changed, shown, answer, now }), now);
}

/**
 * Keep events in the activity log. A write that fails (storage full, say)
 * loses those events and nothing else.
 * @param {import('../core/activity.js').ActivityEvent[]} events
 * @param {number} now
 */
async function logActivity(events, now) {
  try {
    await addActivity(events, now);
  } catch (err) {
    console.error('[mindfulness-overlay] activity not kept', err);
  }
}

/**
 * kept: the site's Keep watchings this run. owed: the rung left unanswered
 * that this one steps up from, or null. memory: the site's rung memory before
 * this rung was due, to go back to if no page draws it.
 * @typedef {{
 *   tabId: number, site: string, rung: Rung, signal: Signal | null, value: number | null, kept: number,
 *   owed: import('../core/state.js').Owed | null, memory: import('../core/drift.js').RungMemory | undefined,
 * }} Due
 */

/**
 * How long a page has to say whether it drew a rung. A page answers at once
 * once its overlay's look has loaded (a local file); past this, the reply is
 * taken as late, and the rung as still remembered, so it isn't sent again
 * every minute.
 */
const CUE_REPLY_MS = 10_000;

/**
 * Send a rung to its tab. shown: the page drew it. ready: the page could
 * have, or may yet (no page script to hear it, or an overlay that can't load
 * its look, is not ready; a reply too late is taken as ready). The words move
 * on only for a rung drawn.
 * @param {Due} due
 * @param {Settings} settings
 * @returns {Promise<{ shown: boolean, ready: boolean }>}
 */
async function sendCue({ tabId, rung, signal, value, kept, owed }, settings) {
  const words = mergeWords(await readWordsSources()).words;
  const { cue, rotation } = cueFor({ rung, signal, value, kept, owed, words, rotation: await loadRotation(), settings });
  /** @type {import('../core/cue.js').Message} */
  const message = { type: MESSAGE.cue, cue };
  const LATE = Symbol('late');
  const late = new Promise((resolve) => setTimeout(() => resolve(LATE), CUE_REPLY_MS));
  const reply = await Promise.race([chrome.tabs.sendMessage(tabId, message).catch(() => null), late]);
  if (reply === LATE) return { shown: false, ready: true };
  const shown = reply?.shown === true;
  if (shown) await saveRotation(rotation);
  return { shown, ready: shown || reply?.ready === true };
}

/** @param {boolean} on */
async function keepDwellAlarm(on) {
  const existing = await chrome.alarms.get(DWELL_ALARM);
  if (on && !existing) await chrome.alarms.create(DWELL_ALARM, { periodInMinutes: 1 });
  if (!on && existing) await chrome.alarms.clear(DWELL_ALARM);
}

/** A journal line as it is kept and sent on: trimmed and capped, '' for none. @param {unknown} line */
function journalLine(line) {
  return typeof line === 'string' ? line.trim().slice(0, JOURNAL_LINE_MAX) : '';
}

async function syncSites() {
  const settings = await loadSettings();
  await registerSites(settings.sites);
}

/** @param {chrome.storage.StorageChange} change */
function sitesChanged(change) {
  return JSON.stringify(change.oldValue?.sites ?? null) !== JSON.stringify(change.newValue?.sites ?? null);
}
