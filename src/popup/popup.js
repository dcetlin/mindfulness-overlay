// The toolbar popup: declare a chosen window before you start, or end one.

import { normalizeSettings } from '../core/vocabulary.js';
import { inChosenWindow } from '../core/drift.js';

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

async function render() {
  const { settings, chosenUntil = 0 } = await chrome.storage.local.get(['settings', 'chosenUntil']);
  const { windowMinutes } = normalizeSettings(settings);
  const now = Date.now();
  const open = inChosenWindow(chosenUntil, now);
  const left = Math.ceil((chosenUntil - now) / 60_000);
  $('#state').textContent = open ? `On purpose. Quiet for ${left} more ${left === 1 ? 'minute' : 'minutes'}.` : 'Watching for drift.';
  $('#choose').textContent = `On purpose · ${windowMinutes} min`;
  $('#choose').hidden = open;
  $('#end').hidden = !open;
}

/** @param {number | undefined} minutes */
async function choose(minutes) {
  await chrome.runtime.sendMessage({ type: 'chosen-window', minutes });
  await render();
}

$('#choose').addEventListener('click', () => choose(undefined));
$('#end').addEventListener('click', () => choose(0));
$('#settings').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
  window.close();
});

await render();
