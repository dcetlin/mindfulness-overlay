// The gate between the browser and the core.
//
// sighting == watched site + page kind. It is the only thing about a page
// that crosses into signal accounting. The URL stops here: nothing past this
// module sees a title, a path, a query or a video id. What a hostname is
// (typed into settings, or read from a tab) is decided here too, including
// which hostnames are one site under two names.

/** @typedef {'item' | 'search' | 'feed'} PageKind */
/** @typedef {{ site: string, kind: PageKind }} Sighting */

/**
 * One site, two names: an alias's pages belong to its site. twitter.com
 * redirects to x.com, so a page there counts toward x.com.
 *
 *   alias == another hostname for a site; it is never a site of its own
 */
export const ALIASES = Object.freeze({ 'twitter.com': 'x.com' });

/** The site a hostname names, an alias (or its subdomain) folded in. @param {string} host */
export function siteNamed(host) {
  for (const [alias, site] of Object.entries(ALIASES)) {
    if (host === alias || host.endsWith('.' + alias)) return site;
  }
  return host;
}

/** Every hostname a site goes by: itself, then its aliases. @param {string} site @returns {string[]} */
export function namesOf(site) {
  return [site, ...Object.keys(ALIASES).filter((alias) => ALIASES[alias] === site)];
}

/**
 * Which watched site a hostname belongs to, or null. "m.youtube.com" belongs
 * to "youtube.com"; "notyoutube.com" does not; "twitter.com" belongs to
 * "x.com".
 * @param {string} hostname
 * @param {readonly string[]} sites
 * @returns {string | null}
 */
export function siteOf(hostname, sites) {
  const host = hostname.toLowerCase();
  for (const site of sites) {
    if (namesOf(site).some((name) => host === name || host.endsWith('.' + name))) return site;
  }
  return null;
}

/**
 * Turn whatever a person typed ("https://www.YouTube.com/feed", "x.com") into
 * bare hostnames, aliases folded into their site, without duplicates.
 * @param {unknown[]} list
 * @returns {string[]}
 */
export function normalizeSites(list) {
  const out = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    let host = entry.trim().toLowerCase();
    if (!host) continue;
    host = host.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '');
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) continue;
    host = siteNamed(host);
    if (!out.includes(host)) out.push(host);
  }
  return out;
}

/**
 * The broad kind of page a path is. Shared by YouTube and X, and by any site
 * that follows the same shapes:
 *   item    one video or a single post (/watch, /shorts/…, /…/status/…)
 *   search  a results page (/results, /search)
 *   feed    anything else: home, timelines, channels, explore
 * @param {string} pathname
 * @returns {PageKind}
 */
export function kindOf(pathname) {
  const p = pathname.toLowerCase();
  if (p === '/watch' || p.startsWith('/watch/') || p.startsWith('/shorts/') || /\/status\/\d/.test(p)) return 'item';
  if (p === '/results' || p === '/search' || p.startsWith('/search/')) return 'search';
  return 'feed';
}

/**
 * @param {string} url
 * @param {readonly string[]} sites
 * @returns {Sighting | null} null when the URL is not on a watched site.
 */
export function toSighting(url, sites) {
  const u = parse(url);
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return null;
  const site = siteOf(u.hostname, sites);
  return site ? { site, kind: kindOf(u.pathname) } : null;
}

/**
 * A short fingerprint that tells one page from the next (one video from the
 * next) without keeping the page's address. Used only to ignore repeat reports
 * of the same page; held in session memory. The salt is random per browser
 * session, so a guess ("was it this video?") can't be checked against a key.
 * The one exception: while an unpacked install reloads itself, keys and salt
 * are carried across in storage.local for the second or two it takes
 * (store.js, carrySession), and deleted on the next load.
 * @param {string} url
 * @param {string} salt
 * @returns {string}
 */
export function pageKey(url, salt) {
  const u = parse(url);
  if (!u) return '';
  const v = u.searchParams.get('v') ?? u.searchParams.get('search_query') ?? u.searchParams.get('q') ?? '';
  return fnv1a(salt + '\u0000' + u.hostname + u.pathname + '\u0000' + v);
}

/** @param {string} url */
function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** 32-bit FNV-1a, as hex: eight characters, not the page itself. */
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
