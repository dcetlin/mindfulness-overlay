// The core's state, and the events that change it. Pure.
//
//   CoreState == signals per site + rung memory per site + chosen window + watched tabs
//
// The browser shell reports three things: a tab is on a page (as a
// sighting), a tab gained or lost attention (visible and focused), and a
// minute passed. This module turns those into signals per site, and says
// when a rung is due. It never sees a URL.

import { onPage, onArrive, onStay, onSeen, afterPractice, onKeepWatching as keepWatchingOn, signalValues, readSignals, emptySignals } from './signals.js';
import { driftOf, nextRung } from './drift.js';
import { MAX_SPAN_MINUTES } from './vocabulary.js';
import { ALIASES } from './sighting.js';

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
 * }} CoreState
 */

/** @returns {CoreState} */
export function emptyState() {
  return { signals: {}, rungs: {}, chosenUntil: 0, tabs: {} };
}

/**
 * Accept stored state that may be partial. Anything kept under an alias
 * (twitter.com, from before it counted as x.com) is dropped, and goes from
 * storage with the next save.
 * @param {Partial<Record<keyof CoreState, unknown>>} raw
 * @returns {CoreState}
 */
export function readState(raw) {
  const obj = (v) => (v && typeof v === 'object' ? /** @type {Record<string, any>} */ (v) : {});
  const sites = (v) => Object.entries(obj(v)).filter(([site]) => !Object.hasOwn(ALIASES, site));
  /** @type {Record<string, SiteSignals>} */
  const signals = {};
  for (const [site, s] of sites(raw.signals)) signals[site] = readSignals(s);
  return {
    signals,
    rungs: Object.fromEntries(sites(raw.rungs)),
    chosenUntil: typeof raw.chosenUntil === 'number' ? raw.chosenUntil : 0,
    tabs: { ...obj(raw.tabs) },
  };
}

/**
 * @param {number} chosenUntil  epoch ms when the chosen window ends (0 if none)
 * @param {number} now
 */
export function inChosenWindow(chosenUntil, now) {
  return chosenUntil > now;
}

/**
 * How much of a span of attention counts: all of it, up to MAX_SPAN_MINUTES.
 * Every place that turns a tab's time into a count (dwell here, minutes in
 * the daily tally) measures it with this.
 * @param {number} since  when the tab's attention was last accounted
 * @param {number} now
 * @returns {number} ms
 */
export function spanOf(since, now) {
  return Math.min(Math.max(0, now - since), MAX_SPAN_MINUTES * 60_000);
}

/**
 * A tab is on a page. Returns the site to evaluate when the page is new.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {Sighting | null} sighting  null when the page is not on a watched site
 * @param {string} key  page fingerprint
 * @param {number} now
 * @returns {{ state: CoreState, site: string | null }}
 */
export function onTabPage(state, tabId, sighting, key, now) {
  const prev = state.tabs[tabId];
  if (!sighting) return { state: prev ? onTabClosed(state, tabId, now) : state, site: null };
  if (prev && prev.site === sighting.site && prev.key === key) return { state, site: null };

  const next = prev ? settle(state, tabId, now) : copy(state);
  const attending = prev?.since != null;
  const arrived = attending && prev.site !== sighting.site;
  // A page alone does not keep the site seen (signals.js, onPage).
  countOutsideWindow(next, sighting.site, now, false, (s) => onPage(arrived ? onArrive(s, now) : s, sighting.kind, now));
  next.tabs[tabId] = { site: sighting.site, kind: sighting.kind, key, since: attending ? now : null };
  return { state: next, site: sighting.site };
}

/**
 * A tab gained or lost attention. Returns the site to evaluate on arrival.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {boolean} attending
 * @param {number} now
 * @returns {{ state: CoreState, site: string | null }}
 */
export function onTabAttention(state, tabId, attending, now) {
  const tab = state.tabs[tabId];
  if (!tab) return { state, site: null };
  if (attending && tab.since == null) {
    const next = copy(state);
    countOutsideWindow(next, tab.site, now, true, (s) => onArrive(s, now));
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
 * @param {CoreState} state
 * @param {number} now
 * @returns {{ state: CoreState, tabs: string[] }} the tabs to evaluate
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
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {CoreState}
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
 * @param {CoreState} state
 * @returns {CoreState}
 */
export function onPractice(state) {
  const next = copy(state);
  for (const site of Object.keys(next.signals)) next.signals[site] = afterPractice(next.signals[site]);
  next.rungs = {};
  return next;
}

/**
 * Keep watching, chosen on a site's veil: one more in that site's run. The
 * signals and the rung memory stay as they are.
 * @param {CoreState} state
 * @param {string} site
 * @param {number} now
 * @returns {CoreState}
 */
export function onKeepWatching(state, site, now) {
  const next = copy(state);
  next.signals[site] = keepWatchingOn(next.signals[site] ?? emptySignals(), now);
  return next;
}

/**
 * Minutes declared on purpose: signals start over and stay quiet until the
 * window ends. A window of 0 minutes ends one early.
 * @param {CoreState} state
 * @param {number} now
 * @param {number} minutes
 * @returns {CoreState}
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
 * Is a rung due on this site now? Remembers the rung it says to show.
 * @param {CoreState} state
 * @param {string} site
 * @param {Record<Signal, number>} limits
 * @param {number} now
 * @returns {{ state: CoreState, show: Rung | null, signal: Signal, value: number }}
 */
export function rungDue(state, site, limits, now) {
  const values = signalValues(state.signals[site] ?? emptySignals(), now);
  const { drift, signal } = driftOf(values, limits);
  const memory = state.rungs[site] ?? { rung: null, at: 0 };
  const r = nextRung({ drift, memory, now });
  const next = r.memory === memory ? state : { ...state, rungs: { ...state.rungs, [site]: r.memory } };
  return { state: next, show: r.show, signal, value: values[signal] };
}

/** @param {CoreState} state */
export function anyAttending(state) {
  return Object.values(state.tabs).some((t) => t.since != null);
}

/**
 * The one place the chosen window is checked. Outside it, apply a signal
 * change to a site. Inside it, signals stay where onChosenWindow set them,
 * at zero, so drift stays at zero and no rung comes due; attention (`seen`)
 * still marks the site as seen, so the window doesn't end in a false rest.
 * Mutates `next`, which must be a copy.
 * @param {CoreState} next
 * @param {string} site
 * @param {number} now
 * @param {boolean} seen
 * @param {(s: SiteSignals) => SiteSignals} change
 */
function countOutsideWindow(next, site, now, seen, change) {
  const s = next.signals[site] ?? emptySignals();
  if (!inChosenWindow(next.chosenUntil, now)) next.signals[site] = change(s);
  else next.signals[site] = seen ? onSeen(s, now) : s;
}

/**
 * Account a tab's time since it was last accounted. A span longer than
 * MAX_SPAN_MINUTES (the computer slept) counts up to the cap and ends
 * there; now is an arrival, so a sleep as long as a rest is a rest.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {CoreState} a copy
 */
function settle(state, tabId, now) {
  const next = copy(state);
  const tab = next.tabs[tabId];
  if (!tab || tab.since == null) return next;
  const span = spanOf(tab.since, now);
  const ended = tab.since + span;
  countOutsideWindow(next, tab.site, now, true, (s) => {
    const stayed = onStay(s, span, tab.kind, ended);
    return ended < now ? onArrive(stayed, now) : stayed;
  });
  next.tabs[tabId] = { ...tab, since: now };
  return next;
}

/** @param {CoreState} state @returns {CoreState} */
function copy(state) {
  return { signals: { ...state.signals }, rungs: { ...state.rungs }, chosenUntil: state.chosenUntil, tabs: { ...state.tabs } };
}
