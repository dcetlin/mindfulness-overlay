// What a person can tune, and how stored settings are made whole. Pure.
//
//   settings == site limits + breath hold + chosen window + top rung + afterwards
//               + Obsidian vault + watched sites
//
// Limits are per site, by one rule:
//
//   a site's limits == its defaults + your own for that site
//   its defaults    == what ships: DEFAULT_LIMITS, with the site's SITE_LIMITS row over them
//
//   DEFAULT_LIMITS == what ships for any site; never stored, never tuned
//   SITE_LIMITS    == what ships for one site, over DEFAULT_LIMITS (x.com's chain and feed)
//   siteLimits     == your own, per site and per signal; a site's "Use defaults" clears them
//
// So "default" always means what ships, and "Use defaults" always restores it.

import { SIGNALS, PRACTICES, AFTERWARDS } from './vocabulary.js';
import { normalizeSites } from './sighting.js';

/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Practice} Practice */
/** @typedef {import('./vocabulary.js').Afterwards} Afterwards */

/**
 * afterwards: what the page does once each practice is done (vocabulary.js).
 * obsidianVault: the vault Open in Obsidian opens; empty for the one last open.
 * @typedef {Partial<Record<Signal, number>>} SomeLimits
 * @typedef {{
 *   siteLimits: Record<string, SomeLimits>,
 *   holdSeconds: number,
 *   windowMinutes: number,
 *   topRung: 'hold' | 'invite',
 *   afterwards: Record<Practice, Afterwards>,
 *   obsidianVault: string,
 *   sites: string[],
 * }} Settings
 */

/** What ships for any site. @type {Readonly<Record<Signal, number>>} */
export const DEFAULT_LIMITS = Object.freeze({ chain: 4, dwell: 20, returns: 5, hops: 4 });

/**
 * What ships for one site, over DEFAULT_LIMITS. A post takes seconds where a
 * video takes minutes, so X's chain sits higher; its feed is where it pulls,
 * so its dwell sits lower. Data, not a branch: any site may have a row.
 * @type {Readonly<Record<string, Readonly<SomeLimits>>>}
 */
export const SITE_LIMITS = Object.freeze({
  'x.com': Object.freeze({ chain: 15, dwell: 15, returns: 6 }),
});

/** @type {Readonly<Settings>} */
export const DEFAULT_SETTINGS = Object.freeze({
  siteLimits: Object.freeze({}),
  holdSeconds: 15,
  windowMinutes: 15,
  topRung: 'hold',
  afterwards: Object.freeze({ breath: 'choose', posture: 'back', walk: 'veiled', journal: 'back' }),
  obsidianVault: '',
  sites: Object.freeze(['youtube.com', 'x.com']),
});

/**
 * A site's defaults: what ships for it, and what its "Use defaults" restores.
 * @param {string} site
 * @returns {Record<Signal, number>}
 */
export function defaultLimitsFor(site) {
  return { ...DEFAULT_LIMITS, ...SITE_LIMITS[site] };
}

/**
 * A site's limits: its defaults, then your own.
 * @param {Settings} settings
 * @param {string} site
 * @returns {Record<Signal, number>}
 */
export function limitsFor(settings, site) {
  return { ...defaultLimitsFor(site), ...settings.siteLimits[site] };
}

/** A vault's name or id is short; anything past this is not one. */
const VAULT_MAX = 200;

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
  /** @type {Record<string, SomeLimits>} */
  const siteLimits = {};
  for (const [typed, own] of Object.entries(r.siteLimits && typeof r.siteLimits === 'object' ? r.siteLimits : {})) {
    const [site] = normalizeSites([typed]);
    if (!site || !own || typeof own !== 'object') continue;
    /** @type {SomeLimits} */
    const some = { ...siteLimits[site] };
    for (const s of SIGNALS) {
      const n = clampNumber(own[s], BOUNDS[s], NaN); // junk is not a limit of your own
      if (!Number.isNaN(n)) some[s] = n;
    }
    if (Object.keys(some).length) siteLimits[site] = some;
  }
  const sites = Array.isArray(r.sites) ? normalizeSites(r.sites) : [...DEFAULT_SETTINGS.sites];
  fromV1(r.limits, sites, siteLimits);
  return {
    siteLimits,
    holdSeconds: clampNumber(r.holdSeconds, BOUNDS.holdSeconds, DEFAULT_SETTINGS.holdSeconds),
    windowMinutes: clampNumber(r.windowMinutes, BOUNDS.windowMinutes, DEFAULT_SETTINGS.windowMinutes),
    topRung: r.topRung === 'invite' ? 'invite' : 'hold',
    afterwards: readAfterwards(r),
    obsidianVault: typeof r.obsidianVault === 'string' ? r.obsidianVault.trim().slice(0, VAULT_MAX) : '',
    sites,
  };
}

/**
 * Each practice's afterwards, falling back to the default. v1.2 had only
 * walkTab, for walk: 'closed' becomes walk → close.
 * @param {Record<string, any>} r
 * @returns {Record<Practice, Afterwards>}
 */
function readAfterwards(r) {
  const stored = r.afterwards && typeof r.afterwards === 'object' ? r.afterwards : {};
  /** @type {Record<Practice, Afterwards>} */
  const out = /** @type {any} */ ({});
  for (const p of PRACTICES) out[p] = AFTERWARDS.includes(stored[p]) ? stored[p] : DEFAULT_SETTINGS.afterwards[p];
  if (!AFTERWARDS.includes(stored.walk) && r.walkTab === 'closed') out.walk = 'close';
  return out;
}

/**
 * v1 kept one set of limits for every site. Each of its values that differs
 * from what ships becomes your own on every watched site that ships nothing
 * of its own (youtube.com; x.com keeps its shipped values), where you haven't
 * set that limit since. The stored key itself is dropped by settleSettings
 * (store.js) on install and update, or by any save before that.
 * @param {unknown} v1
 * @param {readonly string[]} sites
 * @param {Record<string, SomeLimits>} siteLimits  filled in place
 */
function fromV1(v1, sites, siteLimits) {
  if (!v1 || typeof v1 !== 'object') return;
  const old = /** @type {Record<string, unknown>} */ (v1);
  /** @type {SomeLimits} */
  const differs = {};
  for (const s of SIGNALS) {
    const n = clampNumber(old[s], BOUNDS[s], DEFAULT_LIMITS[s]);
    if (n !== DEFAULT_LIMITS[s]) differs[s] = n;
  }
  if (!Object.keys(differs).length) return;
  for (const site of sites) {
    if (Object.hasOwn(SITE_LIMITS, site)) continue;
    siteLimits[site] = { ...differs, ...siteLimits[site] };
  }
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
