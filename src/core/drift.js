// From signals to a rung. Pure.
//
//   drift = max over signals of value / limit
//   whisper at 1×, veil at 1.5×, pause at 2×
//
// A rung is shown when drift first reaches it, and asks again every
// RECUR_MINUTES while drift holds there. A chosen window keeps every rung
// quiet until it ends.

import { SIGNALS, RUNGS, RUNG_AT, RECUR_MINUTES } from './vocabulary.js';

/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Rung} Rung */
/** @typedef {{ rung: Rung | null, at: number }} RungMemory  the rung last shown on a site, and when */

/**
 * @param {Record<Signal, number>} values
 * @param {Record<Signal, number>} limits
 * @returns {{ drift: number, signal: Signal }} the drift and the signal that set it
 */
export function driftOf(values, limits) {
  /** @type {Signal} */
  let signal = SIGNALS[0];
  let drift = 0;
  for (const s of SIGNALS) {
    const d = limits[s] > 0 ? values[s] / limits[s] : 0;
    if (d > drift) {
      drift = d;
      signal = s;
    }
  }
  return { drift, signal };
}

/**
 * @param {number} drift
 * @returns {Rung | null}
 */
export function rungFor(drift) {
  if (drift >= RUNG_AT.pause) return 'pause';
  if (drift >= RUNG_AT.veil) return 'veil';
  if (drift >= RUNG_AT.whisper) return 'whisper';
  return null;
}

/** @param {Rung | null} rung */
const height = (rung) => (rung ? RUNGS.indexOf(rung) + 1 : 0);

/**
 * Decide whether to show a rung now.
 * @param {{ drift: number, memory: RungMemory, now: number, chosenUntil: number }} input
 * @returns {{ show: Rung | null, memory: RungMemory }}
 */
export function nextRung({ drift, memory, now, chosenUntil }) {
  if (inChosenWindow(chosenUntil, now)) return { show: null, memory };
  const rung = rungFor(drift);
  if (!rung) return { show: null, memory: { rung: null, at: 0 } };
  const climbed = height(rung) > height(memory.rung);
  const recurred = rung === memory.rung && now - memory.at >= RECUR_MINUTES * 60_000;
  if (climbed || recurred) return { show: rung, memory: { rung, at: now } };
  // Drift fell back to a lower rung: remember the lower one, but don't re-show it yet.
  if (height(rung) < height(memory.rung)) return { show: null, memory: { rung, at: memory.at } };
  return { show: null, memory };
}

/**
 * @param {number} chosenUntil  epoch ms when the chosen window ends (0 if none)
 * @param {number} now
 */
export function inChosenWindow(chosenUntil, now) {
  return chosenUntil > now;
}

/**
 * The quiet line on a veil or pause that says which signal brought it.
 * @param {Signal} signal
 * @param {number} value
 * @returns {string}
 */
export function signalLine(signal, value) {
  switch (signal) {
    case 'chain':
      return `${value} ${value === 1 ? 'video or post' : 'videos or posts'} in a row`;
    case 'dwell':
      return `${value} ${value === 1 ? 'minute' : 'minutes'} in the feed`;
    case 'returns':
      return `back ${value} ${value === 1 ? 'time' : 'times'} this hour`;
    case 'hops':
      return `${value} ${value === 1 ? 'search' : 'searches'}, nothing settled`;
  }
}
