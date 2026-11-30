// The toolbar popup: declare a chosen window before you start, or end one.

import { inChosenWindow } from '../../core/state.js';
import { MESSAGE } from '../../core/cue.js';
import { loadSettings, loadChosenUntil } from '../store.js';

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

async function render() {
  const [{ windowMinutes }, chosenUntil] = await Promise.all([loadSettings(), loadChosenUntil()]);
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
  /** @type {import('../../core/cue.js').Choice} */
  const choice = { type: MESSAGE.chosenWindow, minutes };
  await chrome.runtime.sendMessage(choice);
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
