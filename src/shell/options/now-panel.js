// The Now panel: each watched site as the core sees it this moment. It
// redraws when the core state or the settings change in storage, and once
// at the next moment the readout changes on its own (options.js); it never
// polls. Times are shown as clock times, so nothing on it goes stale.

import { readout } from '../../core/readout.js';
import { RUNGS, RUNG_AT } from '../../core/vocabulary.js';

/** @typedef {import('../../core/readout.js').SiteReadout} SiteReadout */

/** A meter is full at the pause: twice the limit. */
const FULL = RUNG_AT.pause;

/**
 * @param {HTMLElement} root
 * @param {import('../../core/state.js').CoreState} state
 * @param {import('../../core/settings.js').Settings} settings
 * @param {number} now
 */
export function drawNow(root, state, settings, now) {
  const r = readout(state, settings, now);
  const quiet = r.chosenUntil > 0;
  const head = el('p', 'hint now-window');
  head.textContent = quiet
    ? `A chosen window is open until ${clock(r.chosenUntil)}. No signal counts until it ends.`
    : 'Each meter fills to the pause, at twice its limit. The marks are the whisper and the veil. A run is your time on a site since you were last away 10 minutes or more.';
  head.classList.toggle('quiet', quiet);
  root.replaceChildren(head, ...r.sites.map((s) => siteRow(s, quiet)));
}

/** @param {SiteReadout} s @param {boolean} quiet */
function siteRow(s, quiet) {
  const row = el('article', 'site');
  row.dataset.site = s.site;
  const head = el('header', '');
  head.append(el('h3', '', s.site), rungChips(quiet ? null : s.rung, quiet));
  const meters = el('div', 'meters');
  for (const m of s.meters) {
    const meter = el('div', 'meter');
    meter.dataset.signal = m.signal;
    const bar = el('span', 'bar');
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-label', m.signal);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(m.limit * FULL));
    bar.setAttribute('aria-valuenow', String(Math.min(m.value, m.limit * FULL)));
    bar.setAttribute('aria-valuetext', `${m.value} of a limit of ${m.limit}`);
    const fill = el('i', '');
    fill.style.width = `${Math.min(100, (m.value / (m.limit * FULL)) * 100)}%`;
    bar.append(fill);
    meter.append(el('span', 'name', m.signal), bar, el('span', 'num', `${m.value} / ${m.limit}`));
    meters.append(meter);
  }
  const foot = el('p', 'run');
  const drift = s.drift > 0 ? `drift ${round(s.drift)}× (${s.signal})` : 'no drift';
  foot.textContent = `${drift} · ${runLine(s.run)}`;
  row.append(head, meters, foot);
  return row;
}

/** calm · whisper · veil · pause, with the one drift would bring marked. */
function rungChips(rung, quiet) {
  const chips = el('span', 'rungs');
  if (quiet) chips.append(el('span', 'chosen', 'chosen window'));
  for (const name of ['calm', ...RUNGS]) {
    const on = !quiet && (rung ?? 'calm') === name;
    const chip = el('span', on ? 'on' : '', name);
    if (on) chip.setAttribute('aria-current', 'true');
    chips.append(chip);
  }
  return chips;
}

/** @param {SiteReadout['run']} run */
function runLine(run) {
  if (run.phase === 'unseen') return 'not seen yet';
  if (run.phase === 'resting') return `resting since ${clock(run.since)}`;
  return `running since ${clock(run.since)}`;
}

/** A clock time, with the day when it isn't today. @param {number} t */
function clock(t) {
  const d = new Date(t);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

/** @param {number} n */
const round = (n) => String(Math.round(n * 100) / 100);

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
