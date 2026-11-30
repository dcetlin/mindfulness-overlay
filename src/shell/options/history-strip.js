// The history strip: the last STRIP_DAYS days per watched site, as small
// multiples. One quiet bar per day for minutes on the site, on one scale
// shared by every site, with a dot under it for the highest rung shown.
//
// Each strip is one tab stop. The arrow keys (or the pointer) pick a day,
// and the line under the strip writes out that day's whole tally; it starts
// on today. A redraw keeps the picked day and the focus.

import { lastDays, tallyOf, dayOf } from '../../core/history.js';
import { RUNGS, PRACTICES, SIGNALS } from '../../core/vocabulary.js';

/** @typedef {import('../../core/history.js').History} History */
/** @typedef {import('../../core/history.js').Tally} Tally */

export const STRIP_DAYS = 14;
const MINUTE = 60_000;

/** The day picked on each site's strip, by date. Page memory only. */
const picked = new Map();

/**
 * @param {HTMLElement} root
 * @param {History} history
 * @param {readonly string[]} sites
 * @param {number} now
 */
export function drawHistory(root, history, sites, now) {
  const days = lastDays(now, STRIP_DAYS);
  const today = dayOf(now);
  const focused = /** @type {HTMLElement | null} */ (document.activeElement)?.closest?.('.strip')?.getAttribute('data-site');
  // One scale for every site, so their bars compare.
  const most = Math.max(1, ...sites.flatMap((site) => days.map((d) => tallyOf(history, d, site).ms)));

  const strips = sites.map((site) => {
    const strip = el('div', 'strip');
    strip.dataset.site = site;
    const bars = el('div', 'bars');
    bars.tabIndex = 0;
    bars.setAttribute('role', 'group');
    bars.setAttribute('aria-label', `${site}, the last ${STRIP_DAYS} days. Left and right arrows pick a day.`);
    const line = el('p', 'day-line');
    line.setAttribute('role', 'status');

    const cols = days.map((day) => {
      const t = tallyOf(history, day, site);
      const col = el('div', 'day');
      col.dataset.day = day;
      if (day === today) col.classList.add('today');
      const bar = el('i', 'bar');
      bar.style.height = t.ms > 0 ? `max(2px, ${(t.ms / most) * 100}%)` : '0';
      const top = [...RUNGS].reverse().find((r) => t.rungs[r] > 0);
      col.append(bar, el('b', top ? `dot ${top}` : 'dot'));
      col.addEventListener('pointerenter', () => pick(day));
      bars.append(col);
      return col;
    });

    /** @param {string} day */
    function pick(day) {
      picked.set(site, day);
      for (const c of cols) c.classList.toggle('picked', c.dataset.day === day);
      line.textContent = `${day === today ? 'Today' : dateLabel(day)}: ${describe(tallyOf(history, day, site))}`;
    }
    bars.addEventListener('keydown', (e) => {
      const i = days.indexOf(picked.get(site));
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: days.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      pick(days[Math.max(0, Math.min(days.length - 1, to))]);
    });
    pick(days.includes(picked.get(site)) ? picked.get(site) : today);

    const axis = el('div', 'axis');
    axis.append(el('span', '', dateLabel(days[0])), el('span', '', 'today'));
    strip.append(el('h3', '', site), bars, axis, line);
    return strip;
  });

  const toolbarWindows = history[today]?.toolbarWindows ?? 0;
  const foot = el('p', 'hint');
  foot.textContent = `Scale: the tallest bar is ${minutesText(most)}.`
    + (toolbarWindows ? ` Chosen windows started from the toolbar today: ${toolbarWindows}.` : '');
  root.replaceChildren(...strips, foot);
  if (focused) /** @type {HTMLElement | null} */ (root.querySelector(`.strip[data-site="${CSS.escape(focused)}"] .bars`))?.focus();
}

/** Everything a day's tally holds, in words. @param {Tally} t */
function describe(t) {
  const parts = [minutesText(t.ms)];
  const rungs = RUNGS.filter((r) => t.rungs[r]).map((r) => `${r} ${t.rungs[r]}`);
  parts.push(rungs.length ? rungs.join(', ') : 'no rungs');
  const practices = PRACTICES.filter((p) => t.practices[p]).map((p) => `${p} ${t.practices[p]}`);
  parts.push(practices.length ? practices.join(', ') : 'no practices');
  parts.push(`kept watching ${t.keptWatching}`);
  parts.push(t.chosenWindows === 1 ? '1 chosen window' : `${t.chosenWindows} chosen windows`);
  parts.push(`peaks: ${SIGNALS.map((s) => `${s} ${t.peaks[s]}`).join(', ')}`);
  return parts.join(' · ');
}

/** @param {number} ms */
function minutesText(ms) {
  const m = Math.round(ms / MINUTE);
  return m === 1 ? '1 min' : `${m} min`;
}

/** "Mon 24 Nov" from "2026-11-24", read as a local date. @param {string} day */
function dateLabel(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
