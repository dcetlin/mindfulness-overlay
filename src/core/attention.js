// Where attention is, across watched tabs, and what it adds up to. Pure.
//
// The browser shell reports three things: a tab is on a page (as a
// sighting), a tab gained or lost attention (visible and focused), and a
// minute passed. This module turns those into signals per site, and decides
// when a rung is due. It never sees a URL.

import { onPage, onArrive, onStay, afterPractice, signalValues, readSignals, emptySignals } from './signals.js';
import { driftOf, nextRung, inChosenWindow } from './drift.js';

/** @typedef {import('./signals.js').SiteSignals} SiteSignals */
/** @typedef {import('./sighting.js').Sighting} Sighting */
/** @typedef {import('./sighting.js').PageKind} PageKind */
/** @typedef {import('./drift.js').RungMemory} RungMemory */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Rung} Rung */

/**
 * A watched tab: which site and kind of page it is on, a fingerprint of the
 * page (to ignore repeat reports), and since when its attention is unaccounted
 * (null when the tab is not visible and focused).
 * @typedef {{ site: string, kind: PageKind, key: string, since: number | null }} TabPlace
 */

/**
 * @typedef {{
 *   signals: Record<string, SiteSignals>,
 *   rungs: Record<string, RungMemory>,
 *   chosenUntil: number,
 *   tabs: Record<string, TabPlace>,
 * }} AttentionState
 */

/** @returns {AttentionState} */
export function emptyState() {
  return { signals: {}, rungs: {}, chosenUntil: 0, tabs: {} };
}

/**
 * Accept stored state that may be partial.
 * @param {Partial<Record<keyof AttentionState, unknown>>} raw
 * @returns {AttentionState}
 */
export function readState(raw) {
  const obj = (v) => (v && typeof v === 'object' ? /** @type {Record<string, any>} */ (v) : {});
  /** @type {Record<string, SiteSignals>} */
  const signals = {};
  for (const [site, s] of Object.entries(obj(raw.signals))) signals[site] = readSignals(s);
  return {
    signals,
    rungs: { ...obj(raw.rungs) },
    chosenUntil: typeof raw.chosenUntil === 'number' ? raw.chosenUntil : 0,
    tabs: { ...obj(raw.tabs) },
  };
}

/**
 * A tab is on a page. Returns the site to evaluate when the page is new.
 * @param {AttentionState} state
 * @param {number | string} tabId
 * @param {Sighting | null} sighting  null when the page is not on a watched site
 * @param {string} key  page fingerprint
 * @param {number} now
 * @returns {{ state: AttentionState, site: string | null }}
 */
export function onTabPage(state, tabId, sighting, key, now) {
  const prev = state.tabs[tabId];
  if (!sighting) return { state: prev ? onTabClosed(state, tabId, now) : state, site: null };
  if (prev && prev.site === sighting.site && prev.key === key) return { state, site: null };

  let next = prev ? settle(state, tabId, now) : copy(state);
  const quiet = inChosenWindow(next.chosenUntil, now);
  const attending = prev?.since != null;
  let s = next.signals[sighting.site] ?? emptySignals();
  if (attending && prev.site !== sighting.site && !quiet) s = onArrive(s, now);
  if (!quiet) s = onPage(s, sighting.kind, now);
  next.signals[sighting.site] = s;
  next.tabs[tabId] = { site: sighting.site, kind: sighting.kind, key, since: attending ? now : null };
  return { state: next, site: sighting.site };
}

/**
 * A tab gained or lost attention. Returns the site to evaluate on arrival.
 * @param {AttentionState} state
 * @param {number | string} tabId
 * @param {boolean} attending
 * @param {number} now
 * @returns {{ state: AttentionState, site: string | null }}
 */
export function onTabAttention(state, tabId, attending, now) {
  const tab = state.tabs[tabId];
  if (!tab) return { state, site: null };
  if (attending && tab.since == null) {
    const next = copy(state);
    const s = next.signals[tab.site] ?? emptySignals();
    next.signals[tab.site] = inChosenWindow(next.chosenUntil, now) ? { ...s, lastSeen: now } : onArrive(s, now);
    next.tabs[tabId] = { ...tab, since: now };
    return { state: next, site: tab.site };
  }
  if (!attending && tab.since != null) {
    const next = settle(state, tabId, now);
    next.tabs[tabId] = { ...next.tabs[tabId], since: null };
    return { state: next, site: null };
  }
  return { state, site: null };
}

/**
 * A minute passed: account the time of every tab with attention.
 * @param {AttentionState} state
 * @param {number} now
 * @returns {{ state: AttentionState, tabs: string[] }} the tabs to evaluate
 */
export function onTick(state, now) {
  let next = state;
  const tabs = [];
  for (const [id, tab] of Object.entries(state.tabs)) {
    if (tab.since == null) continue;
    next = settle(next, id, now);
    tabs.push(id);
  }
  return { state: next, tabs };
}

/**
 * @param {AttentionState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {AttentionState}
 */
export function onTabClosed(state, tabId, now) {
  if (!state.tabs[tabId]) return state;
  const next = settle(state, tabId, now);
  delete next.tabs[tabId];
  return next;
}

/**
 * A practice taken or a pause passed: every site's signals start over and
 * every rung is forgotten.
 * @param {AttentionState} state
 * @returns {AttentionState}
 */
export function onPractice(state) {
  const next = copy(state);
  for (const site of Object.keys(next.signals)) next.signals[site] = afterPractice(next.signals[site]);
  next.rungs = {};
  return next;
}

/**
 * Minutes declared on purpose: signals start over and stay quiet until the
 * window ends. A window of 0 minutes ends one early.
 * @param {AttentionState} state
 * @param {number} now
 * @param {number} minutes
 * @returns {AttentionState}
 */
export function onChosenWindow(state, now, minutes) {
  const next = onPractice(state);
  next.chosenUntil = minutes > 0 ? now + minutes * 60_000 : 0;
  for (const [id, tab] of Object.entries(next.tabs)) {
    if (tab.since != null) next.tabs[id] = { ...tab, since: now };
  }
  return next;
}

/**
 * Is a rung due on this site now?
 * @param {AttentionState} state
 * @param {string} site
 * @param {Record<Signal, number>} limits
 * @param {number} now
 * @returns {{ state: AttentionState, show: Rung | null, signal: Signal, value: number }}
 */
export function decide(state, site, limits, now) {
  const values = signalValues(state.signals[site] ?? emptySignals(), now);
  const { drift, signal } = driftOf(values, limits);
  const memory = state.rungs[site] ?? { rung: null, at: 0 };
  const r = nextRung({ drift, memory, now, chosenUntil: state.chosenUntil });
  const next = r.memory === memory ? state : { ...state, rungs: { ...state.rungs, [site]: r.memory } };
  return { state: next, show: r.show, signal, value: values[signal] };
}

/** @param {AttentionState} state */
export function anyAttending(state) {
  return Object.values(state.tabs).some((t) => t.since != null);
}

/**
 * Account a tab's time since it was last accounted.
 * @param {AttentionState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {AttentionState} a copy
 */
function settle(state, tabId, now) {
  const next = copy(state);
  const tab = next.tabs[tabId];
  if (!tab || tab.since == null) return next;
  const s = next.signals[tab.site] ?? emptySignals();
  const quiet = inChosenWindow(next.chosenUntil, now);
  next.signals[tab.site] = quiet ? { ...s, lastSeen: now } : onStay(s, now - tab.since, tab.kind, now);
  next.tabs[tabId] = { ...tab, since: now };
  return next;
}

/** @param {AttentionState} state @returns {AttentionState} */
function copy(state) {
  return { signals: { ...state.signals }, rungs: { ...state.rungs }, chosenUntil: state.chosenUntil, tabs: { ...state.tabs } };
}
