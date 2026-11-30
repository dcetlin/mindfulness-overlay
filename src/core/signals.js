// Signal accounting for one watched site. Pure: each function takes a
// record and a time and returns a new record. Counts and timestamps only.
//
//   chain    videos (or single posts) opened, with no rest away from the site
//   dwell    minutes with a feed page visible and focused
//   returns  arrivals on the site in the last hour
//   hops     searches with no watch settling between them
//
// A rest (REST_MINUTES away) starts chain, dwell and hops over. Returns roll
// off after an hour on their own. A practice taken clears everything.

import { REST_MINUTES, RETURN_GAP_MINUTES, RETURNS_WINDOW_MINUTES } from './vocabulary.js';

/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./sighting.js').PageKind} PageKind */

/**
 * @typedef {{
 *   chain: number,
 *   dwellMs: number,
 *   hops: number,
 *   returns: number[],
 *   lastSeen: number,
 * }} SiteSignals
 */

const MINUTE = 60_000;

/** @returns {SiteSignals} */
export function emptySignals() {
  return { chain: 0, dwellMs: 0, hops: 0, returns: [], lastSeen: 0 };
}

/**
 * Accept a stored record that may be missing fields.
 * @param {unknown} raw
 * @returns {SiteSignals}
 */
export function readSignals(raw) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    chain: num(r.chain),
    dwellMs: num(r.dwellMs),
    hops: num(r.hops),
    returns: Array.isArray(r.returns) ? r.returns.filter((t) => typeof t === 'number') : [],
    lastSeen: num(r.lastSeen),
  };
}

/**
 * After a rest away from the site, the run starts over.
 * @param {SiteSignals} s
 * @param {number} now
 * @returns {SiteSignals}
 */
export function afterRest(s, now) {
  if (s.lastSeen && now - s.lastSeen >= REST_MINUTES * MINUTE) {
    return { ...s, chain: 0, dwellMs: 0, hops: 0 };
  }
  return s;
}

/**
 * A new page on the site: a watch lengthens the chain and settles the hops;
 * a search is one more hop. A page alone does not mark the site as seen;
 * only attention does (onArrive, onStay), so a page that loads in a
 * background tab does not hide the next return.
 * @param {SiteSignals} s
 * @param {PageKind} kind
 * @param {number} now
 * @returns {SiteSignals}
 */
export function onPage(s, kind, now) {
  const r = afterRest(s, now);
  if (kind === 'watch') return { ...r, chain: r.chain + 1, hops: 0 };
  if (kind === 'search') return { ...r, hops: r.hops + 1 };
  return r;
}

/**
 * Attention arrives on the site (a tab of it becomes visible and focused).
 * If it had been away for a while, that is one more return.
 * @param {SiteSignals} s
 * @param {number} now
 * @returns {SiteSignals}
 */
export function onArrive(s, now) {
  const r = afterRest(s, now);
  const away = !r.lastSeen || now - r.lastSeen >= RETURN_GAP_MINUTES * MINUTE;
  const returns = recentReturns(r.returns, now);
  return { ...r, returns: away ? [...returns, now] : returns, lastSeen: now };
}

/**
 * Time spent with the site in front of you. Only feed time counts as dwell,
 * but any time on the site keeps a rest from starting.
 * @param {SiteSignals} s
 * @param {number} ms
 * @param {PageKind} kind
 * @param {number} now
 * @returns {SiteSignals}
 */
export function onStay(s, ms, kind, now) {
  const add = kind === 'feed' && ms > 0 ? ms : 0;
  return { ...s, dwellMs: s.dwellMs + add, lastSeen: now };
}

/**
 * The signal values drift is measured from.
 * @param {SiteSignals} s
 * @param {number} now
 * @returns {Record<Signal, number>}
 */
export function signalValues(s, now) {
  const r = afterRest(s, now);
  return {
    chain: r.chain,
    dwell: Math.floor(r.dwellMs / MINUTE),
    returns: recentReturns(r.returns, now).length,
    hops: r.hops,
  };
}

/** @param {number[]} returns @param {number} now */
function recentReturns(returns, now) {
  return returns.filter((t) => now - t < RETURNS_WINDOW_MINUTES * MINUTE);
}

/**
 * A practice taken or a pause passed: every signal starts over. The site
 * stays "seen", so coming straight back is not counted as a return.
 * @param {SiteSignals} s
 * @returns {SiteSignals}
 */
export function afterPractice(s) {
  return { ...emptySignals(), lastSeen: s.lastSeen };
}
