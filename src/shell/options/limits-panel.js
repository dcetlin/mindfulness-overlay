// The Limits section: each watched site with its own four sliders. Each
// slider says whether its value is the site's default or the site's own, and
// "Use defaults" clears the site's own. A site already drawn keeps its
// elements and only takes new values, and the slider with focus keeps its
// own: a redraw never pulls a slider out of the hand (or the keys) moving it,
// nor sets it back to a value it has already passed.

import { SIGNALS } from '../../core/vocabulary.js';
import { BOUNDS, limitsFor } from '../../core/settings.js';

/** @typedef {import('../../core/settings.js').Settings} Settings */
/** @typedef {import('../../core/vocabulary.js').Signal} Signal */
/**
 * @typedef {{
 *   set: (site: string, signal: Signal, value: number) => void,
 *   reset: (site: string) => void,
 * }} LimitsHooks
 */

/** @type {Record<Signal, { name: string, unit: string, about: string }>} */
const SIGNAL_TEXT = {
  chain: { name: 'Chain', unit: '', about: 'videos (or single posts) in a row' },
  dwell: { name: 'Dwell', unit: 'min', about: 'minutes in a feed' },
  returns: { name: 'Returns', unit: '', about: 'arrivals in an hour, after 2+ minutes away' },
  hops: { name: 'Hops', unit: '', about: 'searches with nothing settling' },
};

/**
 * @param {HTMLElement} root
 * @param {Settings} settings
 * @param {LimitsHooks} hooks
 */
export function drawLimits(root, settings, hooks) {
  const drawn = [...root.children].map((c) => /** @type {HTMLElement} */ (c).dataset.site).join(' ');
  if (drawn !== settings.sites.join(' ')) root.replaceChildren(...settings.sites.map((site) => siteBlock(site, hooks)));
  for (const block of /** @type {HTMLElement[]} */ ([...root.children])) fill(block, settings);
}

/** @param {string} site @param {LimitsHooks} hooks */
function siteBlock(site, hooks) {
  const block = el('article', 'site');
  block.dataset.site = site;
  const head = el('header', '');
  const reset = el('button', 'btn ghost', 'Use defaults');
  reset.setAttribute('aria-label', `Use the default limits for ${site}`);
  reset.addEventListener('click', () => hooks.reset(site));
  head.append(el('h3', '', site), reset);
  const grid = el('div', 'grid2');
  for (const signal of SIGNALS) {
    const t = SIGNAL_TEXT[signal];
    const label = el('label', 'tune');
    label.dataset.signal = signal;
    const input = /** @type {HTMLInputElement} */ (el('input', ''));
    input.type = 'range';
    [input.min, input.max] = BOUNDS[signal].map(String);
    const out = el('output', '');
    input.addEventListener('input', () => (out.textContent = withUnit(input.value, t.unit)));
    input.addEventListener('change', () => hooks.set(site, signal, Number(input.value)));
    const value = el('span', 'value');
    value.append(out, el('span', 'from', ''));
    label.append(t.name, value, el('small', '', t.about), input);
    grid.append(label);
  }
  block.append(head, grid);
  return block;
}

/** @param {HTMLElement} block @param {Settings} settings */
function fill(block, settings) {
  const site = /** @type {string} */ (block.dataset.site);
  const limits = limitsFor(settings, site);
  const own = settings.siteLimits[site] ?? {};
  for (const signal of SIGNALS) {
    const label = /** @type {HTMLElement} */ (block.querySelector(`[data-signal="${signal}"]`));
    const input = /** @type {HTMLInputElement} */ (label.querySelector('input'));
    const from = /** @type {HTMLElement} */ (label.querySelector('.from'));
    if (input !== document.activeElement) {
      input.value = String(limits[signal]);
      /** @type {HTMLElement} */ (label.querySelector('output')).textContent = withUnit(limits[signal], SIGNAL_TEXT[signal].unit);
    }
    const mine = own[signal] != null;
    from.textContent = mine ? 'own' : 'default';
    from.classList.toggle('own', mine);
  }
  /** @type {HTMLButtonElement} */ (block.querySelector('header button')).disabled = Object.keys(own).length === 0;
}

/** @param {string | number} value @param {string} unit */
const withUnit = (value, unit) => (unit ? `${value} ${unit}` : String(value));

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
