// The shell's center: the service worker. It adapts browser events to the
// core and the core's decisions back to tabs. All decisions live in
// src/core; this file only listens, loads, saves and sends.
//
//   tab URL changes ─┐                        ┌─> cue to the tab
//   page attention  ─┼─> sighting ─> core ────┤
//   minute alarm    ─┘                        └─> storage
//
// Listeners are registered at the top level, so they survive the worker
// being stopped and woken. State lives in chrome.storage (see store.js).

import { toSighting, pageKey } from '../core/sighting.js';
import { onTabPage, onTabAttention, onTick, onTabClosed, onPractice, onChosenWindow, decide, anyAttending } from '../core/attention.js';
import { signalLine } from '../core/drift.js';
import { mergeWords, pickLine } from '../core/words.js';
import { PRACTICES } from '../core/vocabulary.js';
import { loadSettings, loadAttention, saveAttention, serially } from './store.js';
import { readWordsSources } from './words.js';
import { registerSites } from './sites.js';

/** @typedef {import('../core/vocabulary.js').Settings} Settings */
/** @typedef {import('../core/vocabulary.js').Rung} Rung */
/** @typedef {import('../core/vocabulary.js').Signal} Signal */
/** @typedef {import('../core/attention.js').AttentionState} AttentionState */

const DWELL_ALARM = 'dwell';
const JOURNAL_LINE_MAX = 2000;
const step = serially();

// ── listeners ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => step(syncSites));
chrome.runtime.onStartup.addListener(() => step(syncSites));
chrome.permissions.onAdded.addListener(() => step(syncSites));
chrome.permissions.onRemoved.addListener(() => step(syncSites));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings && sitesChanged(changes.settings)) step(syncSites);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) step(() => seePage(tabId, info.url));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  step(() => update((state) => ({ state: onTabClosed(state, tabId, Date.now()) })));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === DWELL_ALARM) step(tick);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const tabId = sender.tab?.id;
  switch (message?.type) {
    case 'attention':
      if (tabId != null && sender.url) step(() => attend(tabId, sender.url, !!message.attending));
      return false;
    case 'practice':
      step(() => practice(message, tabId));
      return false;
    case 'chosen-window':
      step(() => chooseWindow(message.minutes)).then(reply);
      return true;
    default:
      return false;
  }
});

// ── flows ────────────────────────────────────────────────────────────────

/** A watched tab changed page (including YouTube's and X's in-page navigation). */
async function seePage(tabId, url) {
  const settings = await loadSettings();
  await update((state) => {
    const r = onTabPage(state, tabId, toSighting(url, settings.sites), pageKey(url), Date.now());
    return { state: r.state, due: r.site ? [[tabId, r.site]] : [] };
  }, settings);
}

/** The page script reports this tab gained or lost attention. */
async function attend(tabId, url, attending) {
  const settings = await loadSettings();
  await update((state) => {
    const now = Date.now();
    // The page's own report also tells us where it is, in case it beat the tab event.
    const paged = onTabPage(state, tabId, toSighting(url, settings.sites), pageKey(url), now);
    const r = onTabAttention(paged.state, tabId, attending, now);
    const site = r.site ?? paged.site;
    return { state: r.state, due: site ? [[tabId, site]] : [] };
  }, settings);
}

/** Every minute while some watched tab has attention: account dwell. */
async function tick() {
  const settings = await loadSettings();
  await update((state) => {
    const r = onTick(state, Date.now());
    return { state: r.state, due: r.tabs.map((id) => [Number(id), r.state.tabs[id].site]) };
  }, settings);
}

/** A practice taken (or a pause passed): signals start over. */
async function practice(message, tabId) {
  if (!PRACTICES.includes(message.practice)) return;
  await update((state) => ({ state: onPractice(state) }));
  if (message.practice === 'journal') await keepJournalLine(message.line);
  if (message.practice === 'walk' && tabId != null) {
    const settings = await loadSettings();
    if (settings.walk === 'close') await chrome.tabs.remove(tabId).catch(() => {});
  }
}

/**
 * Back on purpose, or declared from the toolbar: quiet for the chosen window.
 * @param {number | undefined} minutes  0 ends a window early; default from settings
 */
async function chooseWindow(minutes) {
  const settings = await loadSettings();
  const length = typeof minutes === 'number' ? minutes : settings.windowMinutes;
  let until = 0;
  await update((state) => {
    const next = onChosenWindow(state, Date.now(), length);
    until = next.chosenUntil;
    return { state: next };
  });
  return { chosenUntil: until };
}

// ── plumbing ─────────────────────────────────────────────────────────────

/**
 * Load attention state, apply one change, decide any rungs now due, save,
 * and keep the dwell alarm running only while something has attention.
 * @param {(state: AttentionState) => { state: AttentionState, due?: Array<[number, string]> }} change
 * @param {Settings} [known]
 */
async function update(change, known) {
  const now = Date.now();
  let { state, due = [] } = change(await loadAttention());
  /** @type {Array<[number, Rung, Signal, number]>} */
  const cues = [];
  if (due.length) {
    const settings = known ?? (await loadSettings());
    for (const [tabId, site] of due) {
      const d = decide(state, site, settings.limits, now);
      state = d.state;
      if (d.show) cues.push([tabId, d.show, d.signal, d.value]);
    }
    await saveAttention(state);
    for (const [tabId, rung, signal, value] of cues) await sendCue(tabId, rung, signal, value, settings);
  } else {
    await saveAttention(state);
  }
  await keepDwellAlarm(anyAttending(state));
}

/** @param {number} tabId @param {Rung} rung @param {Signal} signal @param {number} value @param {Settings} settings */
async function sendCue(tabId, rung, signal, value, settings) {
  const words = mergeWords(await readWordsSources()).words;
  const { rotation = {} } = await chrome.storage.local.get('rotation');
  const pick = (group) => {
    const p = pickLine(words[group], rotation[group]);
    rotation[group] = p.index;
    return p.line;
  };
  const cue = {
    rung,
    phrase: pick(rung),
    signal: signalLine(signal, value),
    practices: rung === 'whisper'
      ? { breath: '', posture: [], walk: '', journal: '' }
      : { breath: pick('breath'), posture: words.posture ?? [], walk: pick('walk'), journal: pick('journal') },
    holdSeconds: settings.holdSeconds,
    windowMinutes: settings.windowMinutes,
    topRung: settings.topRung,
    walk: settings.walk,
  };
  await chrome.storage.local.set({ rotation });
  await chrome.tabs.sendMessage(tabId, { type: 'rung', cue }).catch(() => {});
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
  const { journal = [] } = await chrome.storage.local.get('journal');
  await chrome.storage.local.set({ journal: [...journal, { at: Date.now(), line: text }] });
}

async function syncSites() {
  const settings = await loadSettings();
  await registerSites(settings.sites);
}

/** @param {chrome.storage.StorageChange} change */
function sitesChanged(change) {
  return JSON.stringify(change.oldValue?.sites ?? null) !== JSON.stringify(change.newValue?.sites ?? null);
}
