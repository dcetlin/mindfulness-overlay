// The extension keeps itself current with its folder. Chrome reads a page
// script from disk on every page load, but the service worker keeps the code
// it had when it last loaded (#12). So, for an unpacked install only, a
// minute alarm reads the folder's stamp (core/stamp.js), and when it has
// moved on from the stamp read at load, the extension reloads itself.
//
//   loaded (at install, update, reload or browser start) ─┐
//   minute alarm: the folder's stamp now ─────────────────┴─> differs? reload
//
// Installed from a store, the folder never changes under it: nothing here runs.
// A reload clears storage.session, so it is carried across (store.js). After
// the reload, onInstalled re-registers the page script and injects it into
// open watched tabs (sites.js).

import { readHead, commitOf, reloadDue, UNSETTLED } from '../core/stamp.js';
import { loadLoadedStamp, saveLoadedStamp, carrySession, takeCarried } from './store.js';

export const CURRENT_ALARM = 'current';

/**
 * The code just loaded (installed, updated, reloaded, or the browser
 * started): note its stamp and keep the alarm, on an unpacked install only.
 */
export async function loaded() {
  // Taken back (or cleared, if stale) on every load, so nothing carried lingers.
  await takeCarried();
  if (!(await unpacked())) return void (await chrome.alarms.clear(CURRENT_ALARM));
  await saveLoadedStamp(await readStamp());
  await chrome.alarms.create(CURRENT_ALARM, { periodInMinutes: 1 });
}

/** The alarm: reload if the folder has moved on. */
export async function check() {
  if (!(await unpacked())) return;
  const now = await readStamp();
  const was = await loadLoadedStamp();
  // Woken with no stamp noted (enabled again after being turned off, say):
  // the code running was read from the folder as it is, so note it.
  if (was === undefined) return saveLoadedStamp(now);
  if (!reloadDue(was, now)) return;
  await carrySession();
  chrome.runtime.reload();
}

async function unpacked() {
  return (await chrome.management.getSelf()).installType === 'development';
}

/** The folder's stamp, or null if it isn't a git checkout this can read, or is mid-rebase. @returns {Promise<string | null>} */
async function readStamp() {
  for (const path of UNSETTLED) if ((await readFile(`.git/${path}`)) !== null) return null;
  const head = readHead((await readFile('.git/HEAD')) ?? '');
  if (!head) return null;
  if ('commit' in head) return head.commit;
  return commitOf(head.ref, await readFile(`.git/${head.ref}`), await readFile('.git/packed-refs'));
}

/** @param {string} path @returns {Promise<string | null>} */
async function readFile(path) {
  try {
    const r = await fetch(chrome.runtime.getURL(path), { cache: 'no-store' });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}
