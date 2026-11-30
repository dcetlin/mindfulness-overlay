// Watched sites, as the browser sees them: the content script is registered
// for exactly the sites in settings that have host permission, and nowhere
// else. Pages outside them never load any of this extension's code.

import { originFor } from '../core/sighting.js';

const SCRIPT_ID = 'watch';
const PAGE_SCRIPTS = ['src/overlay/overlay.js', 'src/shell/page.js'];

/**
 * @param {readonly string[]} sites
 * @returns {Promise<string[]>} the sites now watched (those with permission)
 */
export async function registerSites(sites) {
  const granted = [];
  for (const site of sites) {
    if (await chrome.permissions.contains({ origins: [originFor(site)] })) granted.push(site);
  }
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (!granted.length) return granted;
  const matches = granted.map(originFor);
  await chrome.scripting.registerContentScripts([
    { id: SCRIPT_ID, matches, js: PAGE_SCRIPTS, runAt: 'document_idle', allFrames: false, persistAcrossSessions: true },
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
