// The core's state, and the events that change it. Pure.
//
//   CoreState == signals per site + rung memory per site + chosen window + watched tabs
//                + the rung owed, if any
//
//   up    == the veil or pause a tab's page is showing, not yet answered; it
//            goes with its cover (the tab closes or goes to another page) or
//            with an answer. seen while the tab has attention
//   owed  == a veil or pause seen and left without an answer: its tab
//            closed, went to another page, or lost attention (to another tab,
//            window or app)
//   answer == a practice, a chosen window (back on purpose), or Keep watching
//
// While a rung is owed, every watched page in front of you opens on it one
// step higher, on any watched site, whatever that site's own drift. An
// answer, on any tab, clears it; so does a rest away from every watched site.
// A page changing in a tab you aren't looking at (autoplay in the
// background) leaves nothing: it only counts once it comes in front of you.
//
// The browser shell reports three things: a tab is on a page (as a
// sighting), a tab gained or lost attention (visible and focused), and a
// minute passed. This module turns those into signals per site, and says
// when a rung is due. It never sees a URL.

import { onPage, onArrive, onStay, onSeen, afterPractice, onKeepWatching as keepWatchingOn, signalValues, readSignals, emptySignals } from './signals.js';
import { driftOf, nextRung, higher, stepUp } from './drift.js';
import { MAX_SPAN_MINUTES, REST_MINUTES, GLANCE_SECONDS } from './vocabulary.js';
import { ALIASES } from './sighting.js';

/** @typedef {import('./signals.js').SiteSignals} SiteSignals */
/** @typedef {import('./sighting.js').Sighting} Sighting */
/** @typedef {import('./sighting.js').PageKind} PageKind */
/** @typedef {import('./drift.js').RungMemory} RungMemory */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Rung} Rung */

/** @typedef {'veil' | 'pause'} AnsweredRung  a rung that asks for an answer */
/**
 * at: when it was drawn. left: when attention last went elsewhere from it,
 * and what was owed before, so a glance back can take that back.
 * @typedef {{ rung: AnsweredRung, seen: boolean, at: number, left?: { at: number, before: Owed | null } }} Up
 */
/** @typedef {{ rung: AnsweredRung, site: string, since: number }} Owed  the rung left, on which site, and when */

/**
 * A watched tab: which site and kind of page it is on, a fingerprint of the
 * page (to ignore repeat reports), since when its attention is unaccounted
 * (null when the tab is not visible and focused), when its present stretch of
 * attention began (`stretch`, null without one), and the rung it shows
 * unanswered, if any.
 * `was` is the kind of page it was on before this one, and until when: a
 * report about that page (how far it was scrolled) can arrive just after.
 * @typedef {{
 *   site: string, kind: PageKind, key: string, since: number | null, stretch?: number | null, up?: Up | null,
 *   was?: { kind: PageKind, until: number },
 * }} TabPlace
 */

/**
 * @typedef {{
 *   signals: Record<string, SiteSignals>,
 *   rungs: Record<string, RungMemory>,
 *   chosenUntil: number,
 *   tabs: Record<string, TabPlace>,
 *   owed: Owed | null,
 * }} CoreState
 */

/** @returns {CoreState} */
export function emptyState() {
  return { signals: {}, rungs: {}, chosenUntil: 0, tabs: {}, owed: null };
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
    owed: readOwed(raw.owed),
  };
}

/** @param {unknown} raw @returns {Owed | null} */
function readOwed(raw) {
  const o = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const ok = (o.rung === 'veil' || o.rung === 'pause') && typeof o.site === 'string' && !Object.hasOwn(ALIASES, o.site)
    && typeof o.since === 'number' && Number.isFinite(o.since);
  return ok ? { rung: o.rung, site: o.site, since: o.since } : null;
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
  // Another page: a rung seen here is left. Its cover stays through in-page
  // navigation, and goes with a new document (onFreshPage).
  owe(next, tabId, now);
  const arrived = attending && prev.site !== sighting.site;
  // A page alone does not keep the site seen (signals.js, onPage).
  countOutsideWindow(next, sighting.site, now, false, (s) => onPage(arrived ? onArrive(s, now) : s, sighting.kind, now));
  // A new site in the same tab starts a new stretch of attention.
  const stretch = attending ? (prev.site === sighting.site ? next.tabs[tabId].stretch ?? now : now) : null;
  next.tabs[tabId] = {
    site: sighting.site, kind: sighting.kind, key, since: attending ? now : null, stretch,
    ...(prev?.up ? { up: prev.up } : {}),
    ...(prev && prev.site === sighting.site ? { was: { kind: prev.kind, until: now } } : {}),
  };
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
    // Attention is one tab's at a time. The tab that had it may say it lost
    // it after this one says it gained it, or not at all: it lost it now.
    let next = copy(state);
    for (const [id, other] of Object.entries(state.tabs)) if (id !== String(tabId) && other.since != null) next = loseAttention(next, id, now);
    countOutsideWindow(next, tab.site, now, true, (s) => onArrive(s, now));
    const { up } = tab;
    // Back within a glance, to the rung you left: nothing was owed for it.
    if (up?.left && now - up.left.at < GLANCE_SECONDS * 1000 && next.owed?.since === up.left.at && next.owed.site === tab.site) next.owed = up.left.before;
    next.tabs[tabId] = { ...tab, since: now, stretch: now, ...(up ? { up: { rung: up.rung, seen: true, at: up.at } } : {}) };
    return { state: next, site: tab.site };
  }
  if (!attending && tab.since != null) return { state: loseAttention(state, tabId, now), site: null };
  return { state, site: null };
}

/**
 * A tab's attention ends: its time is accounted, and a rung it shows is left.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {CoreState} a copy
 */
function loseAttention(state, tabId, now) {
  const next = settle(state, tabId, now);
  const before = next.owed;
  const seen = !!next.tabs[tabId]?.up?.seen;
  leave(next, tabId, now);
  const up = next.tabs[tabId]?.up;
  if (up && seen) next.tabs[tabId] = { ...next.tabs[tabId], up: { ...up, left: { at: now, before } } };
  next.tabs[tabId] = { ...next.tabs[tabId], since: null, stretch: null };
  return next;
}

/**
 * A new document in a known tab (reloaded, say, at the same address): its page
 * script has just started, so no cover is on it. Its rung is left, if seen,
 * and is no longer up.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {CoreState}
 */
export function onFreshPage(state, tabId, now) {
  if (!state.tabs[tabId]?.up) return state;
  const next = copy(state);
  drop(next, tabId, now);
  return next;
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
  drop(next, tabId, now);
  delete next.tabs[tabId];
  return next;
}

/**
 * A practice taken or a pause passed: every site's signals start over,
 * every rung is forgotten, and the rung owed is answered.
 * @param {CoreState} state
 * @returns {CoreState}
 */
export function onPractice(state) {
  const next = answered(state);
  for (const site of Object.keys(next.signals)) next.signals[site] = afterPractice(next.signals[site]);
  next.rungs = {};
  return next;
}

/**
 * Keep watching, chosen on a site's veil: one more in that site's run, and
 * an answer. The signals and the rung memory stay as they are.
 * @param {CoreState} state
 * @param {string} site
 * @param {number} now
 * @returns {CoreState}
 */
export function onKeepWatching(state, site, now) {
  const next = answered(state);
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

/**
 * The rung owed now, or null: none was left, or a rest has passed since, away
 * from every watched site (the signals' rest rule, across all of them).
 * @param {CoreState} state
 * @param {number} now
 * @returns {Owed | null}
 */
export function owedNow(state, now) {
  const { owed } = state;
  if (!owed) return null;
  const lastSeen = Math.max(owed.since, ...Object.values(state.signals).map((s) => s.lastSeen));
  return now - lastSeen >= REST_MINUTES * 60_000 ? null : owed;
}

/**
 * Is the owed rung due on this tab now? It is, one step higher, if the tab
 * has attention and doesn't already show that high. While a rung is owed it
 * governs: the site's own drift brings nothing (`governs`). A rested owed
 * rung is dropped.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {number} now
 * @returns {{ state: CoreState, governs: boolean, show: AnsweredRung | null, owed: Owed | null }}
 */
export function owedDue(state, tabId, now) {
  const owed = owedNow(state, now);
  if (!owed) return { state: state.owed ? { ...copy(state), owed: null } : state, governs: false, show: null, owed: null };
  const rung = stepUp(owed.rung);
  const tab = state.tabs[tabId];
  const show = tab?.since != null && higher(tab.up?.rung, rung) !== tab.up?.rung ? rung : null;
  return { state, governs: true, show, owed };
}

/**
 * A rest is measured from before an event: the attention an arrival brings
 * would otherwise hide the rest it ends. An owed rung that had rested by the
 * time this change began is dropped from its result, unless the change left
 * a rung of its own.
 * @param {CoreState} before
 * @param {CoreState} after
 * @param {number} now
 * @returns {CoreState}
 */
export function forgetRested(before, after, now) {
  if (!before.owed || owedNow(before, now) || after.owed !== before.owed) return after;
  return { ...after, owed: null };
}

/**
 * A veil or pause reached this tab's page. It is seen at once if the tab
 * has attention, or when it next does.
 * @param {CoreState} state
 * @param {number | string} tabId
 * @param {Rung} rung
 * @param {number} now
 * @returns {CoreState}
 */
export function onRungShown(state, tabId, rung, now) {
  const tab = state.tabs[tabId];
  if (!tab || rung === 'whisper') return state;
  const next = copy(state);
  const up = higher(tab.up?.rung, rung);
  next.tabs[tabId] = { ...tab, up: { rung: up, seen: tab.since != null || !!tab.up?.seen, at: up === tab.up?.rung ? tab.up.at : now } };
  return next;
}

/**
 * A rung no page drew (its tab was still loading, say) is not remembered as
 * shown: the site's rung memory goes back to what it was, so the next
 * evaluation can bring it again.
 * @param {CoreState} state
 * @param {string} site
 * @param {RungMemory | undefined} memory  the site's memory before the rung was due
 * @returns {CoreState}
 */
export function onRungMissed(state, site, memory) {
  const rungs = { ...state.rungs };
  if (memory) rungs[site] = memory;
  else delete rungs[site];
  return { ...state, rungs };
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
  // Past the cap the stretch of attention ended where the span did; now is a new one.
  next.tabs[tabId] = { ...tab, since: now, ...(ended < now ? { stretch: now } : {}) };
  return next;
}

/**
 * The tab's rung, seen, is left without an answer: it becomes owed (unless a
 * higher one is owed already, which stays as it is), and is unseen until the
 * tab has attention again. Its cover is still on the page, so it stays up.
 * An unseen rung was never in front of anyone: leaving it owes nothing.
 * Mutates `next`, a copy.
 * @param {CoreState} next
 * @param {number | string} tabId
 * @param {number} now
 */
function leave(next, tabId, now) {
  const tab = next.tabs[tabId];
  if (!tab?.up?.seen) return;
  owe(next, tabId, now);
  next.tabs[tabId] = { ...tab, up: { ...tab.up, seen: false } };
}

/**
 * The tab's rung, if seen, is owed (unless a higher one is owed already,
 * which stays as it is). Mutates `next`, a copy.
 * @param {CoreState} next
 * @param {number | string} tabId
 * @param {number} now
 */
function owe(next, tabId, now) {
  const tab = next.tabs[tabId];
  if (!tab?.up?.seen) return;
  if (higher(next.owed?.rung, tab.up.rung) === tab.up.rung) next.owed = { rung: tab.up.rung, site: tab.site, since: now };
}

/**
 * The tab's cover goes (it closed, or went to another page): its rung is left,
 * and is no longer up. Mutates `next`, a copy.
 * @param {CoreState} next
 * @param {number | string} tabId
 * @param {number} now
 */
function drop(next, tabId, now) {
  leave(next, tabId, now);
  if (next.tabs[tabId]?.up) next.tabs[tabId] = { ...next.tabs[tabId], up: null };
}

/**
 * The extension reloaded itself: each page script took its overlay off its
 * page, so no tab shows a rung any more.
 * @param {Record<string, TabPlace>} tabs
 * @returns {Record<string, TabPlace>}
 */
export function withoutCovers(tabs) {
  return Object.fromEntries(Object.entries(tabs).map(([id, tab]) => [id, tab?.up ? { ...tab, up: null } : tab]));
}

/**
 * An answer, on any tab: nothing is owed, and no rung still up can be left.
 * @param {CoreState} state
 * @returns {CoreState} a copy
 */
function answered(state) {
  const next = copy(state);
  next.owed = null;
  for (const [id, tab] of Object.entries(next.tabs)) if (tab.up) next.tabs[id] = { ...tab, up: null };
  return next;
}

/** @param {CoreState} state @returns {CoreState} */
function copy(state) {
  return { signals: { ...state.signals }, rungs: { ...state.rungs }, chosenUntil: state.chosenUntil, tabs: { ...state.tabs }, owed: state.owed };
}
