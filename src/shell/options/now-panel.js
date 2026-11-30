// How am I doing: each watched site as the core sees it this moment, with
// its limits on the meters themselves. A meter's fill is the signal now; the
// marker on it is the limit, a native range input, so it drags, takes the
// arrow keys and speaks to assistive tech as a slider. Past the marker, two
// ticks show where the veil and the pause would come.
//
// It redraws when the core state or the settings change in storage, and once
// at the next moment the readout changes on its own (options.js); it never
// polls. A site already drawn keeps its elements and takes new values, and
// the marker in hand keeps its own: a redraw never pulls it away.

import { readout } from '../../core/readout.js';
import { RUNGS, RUNG_AT, SIGNALS } from '../../core/vocabulary.js';
import { BOUNDS } from '../../core/settings.js';

/** @typedef {import('../../core/readout.js').SiteReadout} SiteReadout */
/** @typedef {import('../../core/settings.js').Settings} Settings */
/** @typedef {import('../../core/vocabulary.js').Signal} Signal */
/**
 * @typedef {{
 *   set: (site: string, signal: Signal, value: number) => void,
 *   reset: (site: string) => void,
 * }} LimitHooks
 */

/** @type {Record<Signal, { about: string, unit: string }>} */
const SIGNAL_TEXT = {
  chain: { about: 'videos (or single posts) in a row', unit: '' },
  dwell: { about: 'minutes in a feed', unit: 'min' },
  returns: { about: 'arrivals in an hour, after 2+ minutes away', unit: '' },
  hops: { about: 'searches with nothing settling', unit: '' },
};

/**
 * @param {HTMLElement} root
 * @param {import('../../core/state.js').CoreState} state
 * @param {Settings} settings
 * @param {number} now
 * @param {LimitHooks} hooks
 */
export function drawNow(root, state, settings, now, hooks) {
  const r = readout(state, settings, now);
  const quiet = r.chosenUntil > 0;
  let head = /** @type {HTMLElement | null} */ (root.querySelector('.now-window'));
  if (!head) {
    head = el('p', 'hint now-window');
    root.prepend(head);
  }
  head.textContent = quiet ? `A chosen window is open until ${clock(r.chosenUntil)}. No signal counts until it ends.` : '';
  head.hidden = !quiet;

  const drawn = [...root.querySelectorAll('.site')].map((n) => /** @type {HTMLElement} */ (n).dataset.site).join(' ');
  if (drawn !== r.sites.map((s) => s.site).join(' ')) {
    for (const n of root.querySelectorAll('.site')) n.remove();
    root.append(...r.sites.map((s) => siteRow(s.site, hooks)));
  }
  for (const s of r.sites) {
    fill(/** @type {HTMLElement} */ (root.querySelector(`.site[data-site="${s.site}"]`)), s, settings, quiet);
  }
}

/** @param {string} site @param {LimitHooks} hooks */
function siteRow(site, hooks) {
  const row = el('article', 'site');
  row.dataset.site = site;
  const head = el('header', '');
  const reset = el('button', 'btn ghost small', 'Use defaults');
  reset.setAttribute('aria-label', `Use the default limits for ${site}`);
  reset.addEventListener('click', () => hooks.reset(site));
  head.append(el('h3', '', site), el('span', 'rungs'), reset);
  const meters = el('div', 'meters');
  for (const signal of SIGNALS) {
    const meter = el('div', 'meter');
    meter.dataset.signal = signal;
    const track = el('span', 'track');
    const input = /** @type {HTMLInputElement} */ (el('input', 'limit'));
    input.type = 'range';
    // From 0, so the marker sits on the same scale as the fill; 0 is not a limit.
    input.min = '0';
    input.max = String(BOUNDS[signal][1]);
    input.setAttribute('aria-label', `${site} ${signal} limit: ${SIGNAL_TEXT[signal].about}`);
    input.addEventListener('input', () => {
      if (Number(input.value) < BOUNDS[signal][0]) input.value = String(BOUNDS[signal][0]);
      place(meter, signal, Number(input.value));
      // Moved by hand, the limit is the site's own: say so as it moves.
      speak(input, signal, Number(input.value), true, Number(meter.dataset.value ?? 0));
    });
    input.addEventListener('change', () => hooks.set(site, signal, Number(input.value)));
    track.append(el('i', 'fill'), el('b', 'tick veil'), el('b', 'tick pause'), input);
    const name = el('span', 'name', signal);
    name.title = SIGNAL_TEXT[signal].about;
    meter.append(name, track, el('span', 'num'), el('span', 'from'));
    meters.append(meter);
  }
  row.append(head, meters, el('p', 'run'));
  return row;
}

/** @param {HTMLElement} row @param {SiteReadout} s @param {Settings} settings @param {boolean} quiet */
function fill(row, s, settings, quiet) {
  const own = settings.siteLimits[s.site] ?? {};
  for (const m of s.meters) {
    const meter = /** @type {HTMLElement} */ (row.querySelector(`.meter[data-signal="${m.signal}"]`));
    const input = /** @type {HTMLInputElement} */ (meter.querySelector('input'));
    const held = input === document.activeElement;
    const limit = held ? Number(input.value) : m.limit;
    if (!held) input.value = String(m.limit);
    meter.dataset.value = String(m.value);
    place(meter, m.signal, limit);
    const mine = own[m.signal] != null;
    const from = /** @type {HTMLElement} */ (meter.querySelector('.from'));
    from.textContent = mine ? 'own' : 'default';
    from.classList.toggle('own', mine);
    speak(input, m.signal, limit, mine, m.value);
  }
  /** @type {HTMLButtonElement} */ (row.querySelector('header button')).disabled = Object.keys(own).length === 0;
  row.querySelector('.rungs')?.replaceWith(rungChips(quiet ? null : s.rung, quiet));
  const drift = s.drift > 0 ? `drift ${round(s.drift)}× (${s.signal})` : 'no drift';
  /** @type {HTMLElement} */ (row.querySelector('.run')).textContent = `${drift} · ${runLine(s.run)}`;
}

/**
 * Put a meter's fill, its rung ticks and its number on one scale: 0 to the
 * largest limit the signal may take.
 * @param {HTMLElement} meter @param {Signal} signal @param {number} limit
 */
function place(meter, signal, limit) {
  const max = BOUNDS[signal][1];
  const value = Number(meter.dataset.value ?? 0);
  const at = (n) => `${Math.min(1, n / max)}`;
  meter.style.setProperty('--fill', at(value));
  meter.style.setProperty('--veil', at(limit * RUNG_AT.veil));
  meter.style.setProperty('--pause', at(limit * RUNG_AT.pause));
  // A rung past the end of the scale has no place on it.
  meter.querySelector('.tick.veil')?.classList.toggle('past', limit * RUNG_AT.veil > max);
  meter.querySelector('.tick.pause')?.classList.toggle('past', limit * RUNG_AT.pause > max);
  meter.classList.toggle('over', value >= limit);
  /** @type {HTMLElement} */ (meter.querySelector('.num')).textContent = `${value} / ${limit}`;
}

/** @param {Signal} signal */
const unit = (signal) => (SIGNAL_TEXT[signal].unit ? ` ${SIGNAL_TEXT[signal].unit}` : '');

/** What the marker says to assistive tech. @param {HTMLInputElement} input @param {Signal} signal @param {number} limit @param {boolean} mine @param {number} value */
function speak(input, signal, limit, mine, value) {
  input.setAttribute('aria-valuetext', `limit ${limit}${unit(signal)}, ${mine ? 'its own' : 'the default'}; now ${value}`);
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
