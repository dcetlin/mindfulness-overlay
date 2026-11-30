// Watched sites, as the browser sees them: the content script is registered
// for exactly the sites in settings that have host permission, and nowhere
// else. Pages outside them never load any of this extension's code.

const PAGE_SCRIPT_ID = 'page';
const PAGE_SCRIPTS = ['src/overlay/overlay.js', 'src/shell/page.js'];

import { namesOf } from '../core/sighting.js';

/**
 * The host permissions and content-script match patterns for a watched site,
 * one per name it goes by (x.com and its alias twitter.com). "*." also
 * matches the bare domain, so one pattern covers youtube.com, www.youtube.com
 * and m.youtube.com.
 * @param {string} site
 * @returns {string[]}
 */
export function originsFor(site) {
  return namesOf(site).map((name) => `https://*.${name}/*`);
}

/**
 * @param {readonly string[]} sites
 * @returns {Promise<string[]>} the sites now watched (those with permission)
 */
export async function registerSites(sites) {
  const granted = [];
  for (const site of sites) {
    if (await chrome.permissions.contains({ origins: originsFor(site) })) granted.push(site);
  }
  // Every registration is this one script's, whatever id an earlier version gave it.
  const existing = await chrome.scripting.getRegisteredContentScripts();
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
  if (!granted.length) return granted;
  const matches = granted.flatMap(originsFor);
  await chrome.scripting.registerContentScripts([
    { id: PAGE_SCRIPT_ID, matches, js: PAGE_SCRIPTS, runAt: 'document_idle', allFrames: false, persistAcrossSessions: true },
  ]);
  // Tabs already open on a watched site get the script now, not on next load.
  const tabs = await chrome.tabs.query({ url: matches });
  await Promise.all(
    tabs.map((tab) =>
      tab.id == null
        ? null
        : chrome.scripting.executeScript({ target: { tabId: tab.id }, files: PAGE_SCRIPTS }).catch(() => {}),
    ),
  );
  return granted;
}
