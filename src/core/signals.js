// Signal accounting for one watched site. Pure: each function takes a
// record and a time and returns a new record. Counts and timestamps only.
//
//   chain    items (videos or single posts) opened, with no rest away from the site
//   dwell    minutes with a feed page visible and focused
//   returns  arrivals on the site in the last hour
//   hops     searches with no item settling between them
//
// A rest (REST_MINUTES away) starts chain, dwell and hops over. Returns roll
// off after an hour on their own. A practice taken clears every signal.
//
//   run  == attention on a site since its last rest; runStart is when it began
//   kept == Keep watchings in this run; a rest or a practice (and so a
//           chosen window) resets it, and it never resets a signal

import { REST_MINUTES, RETURN_GAP_MINUTES, RETURNS_SPAN_MINUTES, KEEP_WAIT_SECONDS } from './vocabulary.js';

/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./sighting.js').PageKind} PageKind */

/**
 * @typedef {{
 *   chain: number,
 *   dwellMs: number,
 *   hops: number,
 *   returns: number[],
 *   lastSeen: number,
 *   runStart: number,
 *   kept: number,
 * }} SiteSignals
 */

const MINUTE = 60_000;

/** @returns {SiteSignals} */
export function emptySignals() {
  return { chain: 0, dwellMs: 0, hops: 0, returns: [], lastSeen: 0, runStart: 0, kept: 0 };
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
    runStart: num(r.runStart),
    kept: num(r.kept),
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
    return { ...s, chain: 0, dwellMs: 0, hops: 0, runStart: 0, kept: 0 };
  }
  return s;
}

/**
 * A new page on the site: an item lengthens the chain and settles the hops;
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
  if (kind === 'item') return { ...r, chain: r.chain + 1, hops: 0 };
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
  return { ...r, returns: away ? [...returns, now] : returns, lastSeen: now, runStart: r.runStart || now };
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
  return { ...s, dwellMs: s.dwellMs + add, lastSeen: now, runStart: s.runStart || now - Math.max(0, ms) };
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
  return returns.filter((t) => now - t < RETURNS_SPAN_MINUTES * MINUTE);
}

/**
 * A practice taken or a pause passed: every signal starts over. The site
 * stays "seen", so coming straight back is not counted as a return, and the
 * run goes on: a practice is not a rest.
 * @param {SiteSignals} s
 * @returns {SiteSignals}
 */
export function afterPractice(s) {
  return { ...emptySignals(), lastSeen: s.lastSeen, runStart: s.runStart };
}

/**
 * Attention on the site that counts nothing (inside a chosen window): the
 * site is seen, and a run begins if none is going or a rest has passed.
 * @param {SiteSignals} s
 * @param {number} now
 * @returns {SiteSignals}
 */
export function onSeen(s, now) {
  const rested = s.lastSeen > 0 && now - s.lastSeen >= REST_MINUTES * MINUTE;
  return { ...s, lastSeen: now, runStart: rested || !s.runStart ? now : s.runStart, kept: rested ? 0 : s.kept };
}

/**
 * Keep watching, chosen on the veil: one more in this run. Nothing else
 * changes; the signals go on climbing.
 * @param {SiteSignals} s
 * @param {number} now
 * @returns {SiteSignals}
 */
export function onKeepWatching(s, now) {
  const r = afterRest(s, now);
  return { ...r, kept: r.kept + 1 };
}

/**
 * The Keep watchings in this run, now (a rest since resets them).
 * @param {SiteSignals} s
 * @param {number} now
 */
export function keptOf(s, now) {
  return afterRest(s, now).kept;
}

/**
 * How long Keep watching waits, in seconds, after this many in the run:
 * KEEP_WAIT_SECONDS times one more. 4, 8, 12…
 * @param {number} kept
 */
export function keepWaitSeconds(kept) {
  return KEEP_WAIT_SECONDS * (1 + kept);
}

/**
 * Where the site's run stands: never seen, resting since it was last seen
 * (a rest or longer ago), or running since its run began.
 * @param {SiteSignals} s
 * @param {number} now
 * @returns {{ phase: 'unseen' } | { phase: 'resting', since: number } | { phase: 'running', since: number }}
 */
export function runOf(s, now) {
  if (!s.lastSeen) return { phase: 'unseen' };
  if (now - s.lastSeen >= REST_MINUTES * MINUTE) return { phase: 'resting', since: s.lastSeen };
  return { phase: 'running', since: s.runStart || s.lastSeen };
}
