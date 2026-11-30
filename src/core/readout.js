// What the options page's Now panel shows, from the core state. Pure.
//
//   readout == per watched site: each signal against the site's own limit, the drift,
//              the rung that drift would bring, and the run;
//              plus when the chosen window ends, which quiets every site

import { SIGNALS, REST_MINUTES, RETURNS_SPAN_MINUTES } from './vocabulary.js';
import { signalValues, emptySignals, runOf } from './signals.js';
import { driftOf, rungFor } from './drift.js';
import { inChosenWindow } from './state.js';
import { limitsFor } from './settings.js';

/** @typedef {import('./state.js').CoreState} CoreState */
/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Rung} Rung */

/**
 * @typedef {{
 *   site: string,
 *   meters: Array<{ signal: Signal, value: number, limit: number }>,
 *   drift: number,
 *   signal: Signal,
 *   rung: Rung | null,
 *   run: ReturnType<typeof runOf>,
 * }} SiteReadout
 */

/**
 * @param {CoreState} state
 * @param {Settings} settings
 * @param {number} now
 * @returns {{ chosenUntil: number, sites: SiteReadout[] }}  chosenUntil is 0 outside a window
 */
export function readout(state, settings, now) {
  const sites = settings.sites.map((site) => {
    const s = state.signals[site] ?? emptySignals();
    const values = signalValues(s, now);
    const limits = limitsFor(settings, site);
    const { drift, signal } = driftOf(values, limits);
    return {
      site,
      meters: SIGNALS.map((sig) => ({ signal: sig, value: values[sig], limit: limits[sig] })),
      drift,
      signal,
      rung: rungFor(drift),
      run: runOf(s, now),
    };
  });
  return { chosenUntil: inChosenWindow(state.chosenUntil, now) ? state.chosenUntil : 0, sites };
}

/**
 * The next moment the readout changes with no event at all: a chosen
 * window ends, a rest arrives, a return rolls off the hour. 0 if none.
 * @param {CoreState} state
 * @param {Settings} settings
 * @param {number} now
 * @returns {number}
 */
export function readoutChangesAt(state, settings, now) {
  const times = [state.chosenUntil];
  for (const site of settings.sites) {
    const s = state.signals[site];
    if (!s) continue;
    if (s.lastSeen) times.push(s.lastSeen + REST_MINUTES * 60_000);
    for (const t of s.returns) times.push(t + RETURNS_SPAN_MINUTES * 60_000);
  }
  const ahead = times.filter((t) => t > now);
  return ahead.length ? Math.min(...ahead) : 0;
}
