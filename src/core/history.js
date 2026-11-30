// A short history: one tally per watched site per day, kept KEEP_DAYS. Pure.
// Counts and peaks only; nothing about any page.
//
//   tally          == minutes on the site + each signal's peak + each rung shown
//                     + each practice taken + chosen windows started
//   toolbarWindows == chosen windows started from the toolbar, on no site
//   day            == a local calendar date, "YYYY-MM-DD"
//
// Three facts feed it, each recorded on the day it happens: an update of the
// core state (time and peaks, and the rungs it showed), a practice taken,
// and a chosen window started. Every write prunes days past KEEP_DAYS.

import { SIGNALS, RUNGS, PRACTICES } from './vocabulary.js';
import { signalValues } from './signals.js';
import { spanOf } from './state.js';
import { ALIASES } from './sighting.js';

/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Rung} Rung */
/** @typedef {import('./vocabulary.js').Practice} Practice */
/** @typedef {import('./state.js').CoreState} CoreState */

/**
 * @typedef {{
 *   ms: number,
 *   peaks: Record<Signal, number>,
 *   rungs: Record<Rung, number>,
 *   practices: Record<Practice, number>,
 *   keptWatching: number,
 *   chosenWindows: number,
 * }} Tally
 */
/** @typedef {{ sites: Record<string, Tally>, toolbarWindows: number }} DayTally */
/** @typedef {Record<string, DayTally>} History */

/** Days kept, today included. */
export const KEEP_DAYS = 30;

/** @param {number} now @returns {string} */
export function dayOf(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The days ending today, oldest first.
 * @param {number} now
 * @param {number} count
 * @returns {string[]}
 */
export function lastDays(now, count) {
  const d = new Date(now);
  const out = [];
  for (let i = count - 1; i >= 0; i--) out.push(dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12).getTime()));
  return out;
}

/** @returns {Tally} */
export function emptyTally() {
  const zero = (names) => Object.fromEntries(names.map((n) => [n, 0]));
  return { ms: 0, peaks: zero(SIGNALS), rungs: zero(RUNGS), practices: zero(PRACTICES), keptWatching: 0, chosenWindows: 0 };
}

/**
 * Accept stored history that may be partial or hand-edited.
 * @param {unknown} raw
 * @returns {History}
 */
export function readHistory(raw) {
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {});
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  const counts = (v, names) => Object.fromEntries(names.map((n) => [n, num(obj(v)[n])]));
  /** @type {History} */
  const out = {};
  for (const [day, d] of Object.entries(obj(raw))) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    /** @type {Record<string, Tally>} */
    const sites = {};
    for (const [site, t] of Object.entries(obj(obj(d).sites))) {
      if (Object.hasOwn(ALIASES, site)) continue; // twitter.com, from before it counted as x.com
      sites[site] = {
        ms: num(obj(t).ms),
        peaks: counts(obj(t).peaks, SIGNALS),
        rungs: counts(obj(t).rungs, RUNGS),
        practices: counts(obj(t).practices, PRACTICES),
        keptWatching: num(obj(t).keptWatching),
        chosenWindows: num(obj(t).chosenWindows),
      };
    }
    out[day] = { sites, toolbarWindows: num(obj(d).toolbarWindows) };
  }
  return out;
}

/**
 * The core state changed: time spent, peaks raised, and the rungs it showed.
 * Time is read from the tabs: a tab's attention is accounted when its
 * `since` moves on, or ends, measured by spanOf (state.js), as dwell is.
 * @param {History} history
 * @param {{ before: CoreState, after: CoreState, shown: Array<{ site: string, rung: Rung }>, now: number }} change
 * @returns {History}  the same object when nothing was tallied
 */
export function tallyUpdate(history, { before, after, shown, now }) {
  /** @type {Record<string, number>} */
  const spent = {};
  for (const [id, tab] of Object.entries(before.tabs)) {
    if (tab.since == null) continue;
    const next = after.tabs[id];
    if (next && next.since === tab.since) continue;
    const ms = spanOf(tab.since, now);
    if (ms > 0) spent[tab.site] = (spent[tab.site] ?? 0) + ms;
  }
  // Peaks only where a signal rose past today's peak.
  const today = dayOf(now);
  /** @type {Record<string, Record<Signal, number>>} */
  const raised = {};
  for (const site of Object.keys(after.signals)) {
    if (after.signals[site] === before.signals[site]) continue;
    const values = signalValues(after.signals[site], now);
    const peaks = tallyOf(history, today, site).peaks;
    if (SIGNALS.some((s) => values[s] > peaks[s])) {
      raised[site] = /** @type {Record<Signal, number>} */ (Object.fromEntries(SIGNALS.map((s) => [s, Math.max(peaks[s], values[s])])));
    }
  }
  if (!Object.keys(spent).length && !Object.keys(raised).length && !shown.length) return history;
  return onDay(history, now, (day) => {
    for (const [site, ms] of Object.entries(spent)) change(day, site, (t) => ({ ...t, ms: t.ms + ms }));
    for (const [site, peaks] of Object.entries(raised)) change(day, site, (t) => ({ ...t, peaks }));
    for (const { site, rung } of shown) change(day, site, (t) => ({ ...t, rungs: { ...t.rungs, [rung]: t.rungs[rung] + 1 } }));
  });
}

/**
 * @param {History} history
 * @param {string} site
 * @param {Practice} practice
 * @param {number} now
 * @returns {History}
 */
export function tallyPractice(history, site, practice, now) {
  return onDay(history, now, (day) => {
    change(day, site, (t) => ({ ...t, practices: { ...t.practices, [practice]: t.practices[practice] + 1 } }));
  });
}

/**
 * Keep watching chosen on a site's veil: the mirror of a practice taken.
 * @param {History} history
 * @param {string} site
 * @param {number} now
 * @returns {History}
 */
export function tallyKeepWatching(history, site, now) {
  return onDay(history, now, (day) => {
    change(day, site, (t) => ({ ...t, keptWatching: t.keptWatching + 1 }));
  });
}

/**
 * A chosen window started: on a site (back on purpose), or from the toolbar.
 * @param {History} history
 * @param {string | null} site  null when started from the toolbar
 * @param {number} now
 * @returns {History}
 */
export function tallyWindow(history, site, now) {
  return onDay(history, now, (day) => {
    if (site) change(day, site, (t) => ({ ...t, chosenWindows: t.chosenWindows + 1 }));
    else day.toolbarWindows += 1;
  });
}

/**
 * Today's tally for one site, or an empty one.
 * @param {History} history
 * @param {string} day
 * @param {string} site
 * @returns {Tally}
 */
export function tallyOf(history, day, site) {
  return history[day]?.sites[site] ?? emptyTally();
}

/**
 * Copy today's entry, let `write` change the copy, and prune past KEEP_DAYS.
 * @param {History} history
 * @param {number} now
 * @param {(day: DayTally) => void} write
 * @returns {History}
 */
function onDay(history, now, write) {
  const today = dayOf(now);
  const oldest = lastDays(now, KEEP_DAYS)[0];
  /** @type {History} */
  const next = {};
  for (const [day, d] of Object.entries(history)) if (day >= oldest) next[day] = d;
  const prev = next[today] ?? { sites: {}, toolbarWindows: 0 };
  const day = { sites: { ...prev.sites }, toolbarWindows: prev.toolbarWindows };
  write(day);
  next[today] = day;
  return next;
}

/**
 * @param {DayTally} day  a copy, from onDay
 * @param {string} site
 * @param {(t: Tally) => Tally} fn
 */
function change(day, site, fn) {
  day.sites[site] = fn(day.sites[site] ?? emptyTally());
}
