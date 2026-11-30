// The words everything else is built from. Pure: no browser calls.
//
//   drift   attention gone from chosen to pulled: the strongest signal over its limit
//   signal  a broad rhythm per watched site: chain, dwell, returns, hops
//   limit   where a signal starts to count as drift
//   rung    the overlay's answer to drift: whisper, veil, pause
//   practice  what the body can do instead: breath, posture, walk, journal
//   words   the phrases each rung and practice speaks, grouped by name
//   chosen window  minutes declared on purpose; signals stay quiet
//   walkTab  what a walk does with the tab: leaves it veiled, or closes it

/** @typedef {'chain' | 'dwell' | 'returns' | 'hops'} Signal */
/** @typedef {'whisper' | 'veil' | 'pause'} Rung */
/** @typedef {'breath' | 'posture' | 'walk' | 'journal'} Practice */

/** @type {readonly Signal[]} */
export const SIGNALS = Object.freeze(['chain', 'dwell', 'returns', 'hops']);

/** @type {readonly Rung[]} */
export const RUNGS = Object.freeze(['whisper', 'veil', 'pause']);

/** @type {readonly Practice[]} */
export const PRACTICES = Object.freeze(['breath', 'posture', 'walk', 'journal']);

/** Drift at which each rung arrives: at the limit, half again past it, double. */
export const RUNG_AT = Object.freeze({ whisper: 1, veil: 1.5, pause: 2 });

/** rest == minutes away from a watched site after which its chain, dwell and hops start over. */
export const REST_MINUTES = 10;

/** recur == minutes before a rung asks again while drift holds at that rung. */
export const RECUR_MINUTES = 5;

/** A return is an arrival after at least this many minutes away from the site. */
export const RETURN_GAP_MINUTES = 2;

/** Returns are counted over a rolling hour. */
export const RETURNS_WINDOW_MINUTES = 60;

/**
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
 * Turn whatever a person typed ("https://www.YouTube.com/feed", "x.com") into
 * bare hostnames, without duplicates.
 * @param {unknown[]} list
 * @returns {string[]}
 */
export function normalizeSites(list) {
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    let host = item.trim().toLowerCase();
    if (!host) continue;
    host = host.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '');
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) continue;
    if (!out.includes(host)) out.push(host);
  }
  return out;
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
