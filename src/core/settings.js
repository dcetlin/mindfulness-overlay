// What a person can tune, and how stored settings are made whole. Pure.
//
//   settings == limits + breath hold + chosen window + top rung + walk + watched sites

import { SIGNALS } from './vocabulary.js';
import { normalizeSites } from './sighting.js';

/** @typedef {import('./vocabulary.js').Signal} Signal */

/**
 * walkTab: what a walk does with the tab, leave it veiled or close it.
 * @typedef {{
 *   limits: Record<Signal, number>,
 *   holdSeconds: number,
 *   windowMinutes: number,
 *   topRung: 'hold' | 'invite',
 *   walkTab: 'veiled' | 'closed',
 *   sites: string[],
 * }} Settings
 */

/** @type {Readonly<Settings>} */
export const DEFAULT_SETTINGS = Object.freeze({
  limits: Object.freeze({ chain: 4, dwell: 20, returns: 5, hops: 4 }),
  holdSeconds: 15,
  windowMinutes: 15,
  topRung: 'hold',
  walkTab: 'veiled',
  sites: Object.freeze(['youtube.com', 'x.com', 'twitter.com']),
});

/** The range each number setting may take. The options page's sliders read these too. */
export const BOUNDS = Object.freeze({
  chain: [1, 20],
  dwell: [1, 120],
  returns: [1, 20],
  hops: [1, 20],
  holdSeconds: [3, 120],
  windowMinutes: [1, 120],
});

/**
 * Settings as stored may be partial, stale or hand-edited. This gives back a
 * whole, valid Settings object, falling back to the default for anything off.
 * @param {unknown} raw
 * @returns {Settings}
 */
export function normalizeSettings(raw) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const limitsIn = r.limits && typeof r.limits === 'object' ? r.limits : {};
  /** @type {Record<Signal, number>} */
  const limits = /** @type {any} */ ({});
  for (const s of SIGNALS) limits[s] = clampNumber(limitsIn[s], BOUNDS[s], DEFAULT_SETTINGS.limits[s]);
  const sites = Array.isArray(r.sites) ? normalizeSites(r.sites) : [...DEFAULT_SETTINGS.sites];
  return {
    limits,
    holdSeconds: clampNumber(r.holdSeconds, BOUNDS.holdSeconds, DEFAULT_SETTINGS.holdSeconds),
    windowMinutes: clampNumber(r.windowMinutes, BOUNDS.windowMinutes, DEFAULT_SETTINGS.windowMinutes),
    topRung: r.topRung === 'invite' ? 'invite' : 'hold',
    walkTab: r.walkTab === 'closed' ? 'closed' : 'veiled',
    sites,
  };
}

/**
 * @param {unknown} value
 * @param {readonly number[]} bounds
 * @param {number} fallback
 */
function clampNumber(value, [min, max], fallback) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
