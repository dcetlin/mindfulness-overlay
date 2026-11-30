// The look: whisper, veil, pause. DOM only; no extension calls, so it works
// in any browser's content script. Rendered in a closed Shadow DOM so a site's
// CSS can't reach in and ours can't leak out.
//
// Loaded as a classic content script (they can't be ES modules), it defines
// one name in the extension's isolated world: mindfulnessOverlay.create().
//
// The host element carries data-rung and data-card so tests can see which
// rung and which card are up without opening the closed shadow root.

(() => {
  if (globalThis.mindfulnessOverlay) return;

  // What the shell hands the overlay (a cue) and what it hands back (a
  // choice) are defined in src/core/cue.js.
  /** @typedef {import('../core/cue.js').Cue} Cue */
  /** @typedef {import('../core/cue.js').Choice} Choice */

  const WHISPER_MS = 8000;
  const QUIET_DELAY_MS = 4000; // "Keep watching" waits this long before it can be pressed
  const THANKS_MS = 2600;
  const RING_R = 84;
  const RING_C = 2 * Math.PI * RING_R;

  const CSS = `
:host{
  --surface:#ffffff; --ink:#1d2430; --muted:#5d6878; --line:#d5dae1;
  --breath:#3d6f86; --veil:rgba(22,30,42,.55); --veil-deep:rgba(14,20,30,.86);
  --card:#f8fafb; --card-ink:#1d2430;
  --deep-ink:#e9eef3; --deep-muted:#9fb0c0; --deep-breath:#8cc0d4;
  --f-voice:"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;
  --f-body:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  --f-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
}
@media (prefers-color-scheme: dark){:host{
  --surface:#1a2029; --ink:#e3e7ec; --muted:#97a2b1; --line:#2c3441;
  --breath:#8cc0d4; --veil:rgba(6,9,14,.6); --veil-deep:rgba(4,6,10,.9);
  --card:#1f2631; --card-ink:#e3e7ec;
}}
*{box-sizing:border-box}
.whisper{position:fixed;left:20px;bottom:22px;max-width:min(70vw,560px);font:italic 19px/1.4 var(--f-voice);color:var(--ink);
  background:color-mix(in srgb,var(--surface) 84%,transparent);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
  padding:8px 14px;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.12);
  opacity:0;transform:translateY(6px);transition:opacity 1.4s ease,transform 1.4s ease;pointer-events:none}
.whisper.on{opacity:1;transform:none}
.veil[hidden]{display:none}
.veil{position:fixed;inset:0;display:grid;place-items:center;padding:20px;opacity:0;pointer-events:none;
  transition:opacity .9s ease,background-color .9s ease,backdrop-filter .9s ease;font:15px/1.55 var(--f-body);color:var(--card-ink)}
.veil.on{opacity:1;pointer-events:auto}
.veil.v2{background:var(--veil);backdrop-filter:blur(2px) saturate(.35);-webkit-backdrop-filter:blur(2px) saturate(.35)}
.veil.v3{background:var(--veil-deep);backdrop-filter:blur(6px) saturate(0);-webkit-backdrop-filter:blur(6px) saturate(0)}
.card{background:var(--card);color:var(--card-ink);border-radius:14px;padding:26px 26px 20px;max-width:440px;width:100%;
  box-shadow:0 20px 60px rgba(0,0,0,.25);display:grid;gap:18px}
.v3 .card{background:transparent;box-shadow:none;color:var(--deep-ink);text-align:center;justify-items:center}
.phrase{margin:0;font:24px/1.3 var(--f-voice);text-wrap:balance}
.signal{font:11px/1.4 var(--f-mono);color:var(--muted);letter-spacing:.02em}
.v3 .signal{color:var(--deep-muted)}
.practices{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.practices button{font:500 14px/1.3 var(--f-body);text-align:left;padding:10px 12px;border-radius:8px;border:1px solid var(--line);
  background:var(--surface);color:var(--ink);cursor:pointer}
.practices button:hover,.practices button:focus-visible{border-color:var(--breath);outline:none}
.practices small{display:block;font-weight:400;color:var(--muted);font-size:12px;margin-top:2px}
.quiet{background:none;border:none;color:var(--muted);font:13px var(--f-body);cursor:pointer;padding:4px;justify-self:start;
  opacity:0;transition:opacity 1s ease;text-decoration:underline;text-underline-offset:3px}
.quiet.ready{opacity:1}
.quiet:disabled{cursor:default}
.v3 .quiet{justify-self:center;color:var(--deep-muted)}
.detail{display:grid;gap:12px;width:100%}
.detail p{margin:0;font:18px/1.45 var(--f-voice)}
.detail ol{margin:0;padding-left:20px;font:17px/1.5 var(--f-voice)}
.detail textarea{width:100%;min-height:110px;font:16px/1.5 var(--f-voice);padding:10px;border-radius:8px;border:1px solid var(--line);
  background:var(--surface);color:var(--ink);resize:vertical}
.detail textarea:focus-visible{outline:2px solid var(--breath);outline-offset:1px}
.row-btns{display:flex;flex-wrap:wrap;gap:8px}
.v3 .row-btns{justify-content:center}
.btn{font:500 14px var(--f-body);padding:9px 14px;border-radius:8px;border:1px solid var(--breath);background:var(--breath);color:var(--surface);cursor:pointer}
.btn.ghost{background:transparent;color:var(--breath)}
.v3 .btn{border-color:var(--deep-breath);background:var(--deep-breath);color:#0e141c}
.v3 .btn.ghost{background:transparent;color:var(--deep-breath)}
.btn:focus-visible,.quiet:focus-visible{outline:2px solid var(--breath);outline-offset:2px}
.v3 .btn:focus-visible,.v3 .quiet:focus-visible{outline-color:var(--deep-breath)}
.ring{position:relative;width:180px;height:180px;display:grid;place-items:center;user-select:none;-webkit-user-select:none;
  touch-action:none;cursor:pointer;border-radius:50%}
.ring:focus-visible{outline:2px solid var(--deep-breath);outline-offset:6px}
.ring svg{position:absolute;inset:0;transform:rotate(-90deg)}
.ring-bg{fill:none;stroke:rgba(140,192,212,.18);stroke-width:6}
.ring-fg{fill:none;stroke:var(--deep-breath);stroke-width:6;stroke-linecap:round;transition:stroke-dashoffset .25s linear}
.ring-label{font:13px/1.4 var(--f-mono);color:#cfdbe5;text-align:center;position:relative}
.ring-label b{display:block;font:400 34px/1.2 var(--f-voice);color:var(--deep-ink)}
.ring.holding .ring-bg{animation:swell 4s ease-in-out infinite}
@keyframes swell{50%{stroke:rgba(140,192,212,.34)}}
.end{margin:0;font:26px/1.3 var(--f-voice);color:var(--deep-ink)}
.choices{opacity:0;transition:opacity 1s ease}
.choices.ready{opacity:1}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (prefers-reduced-motion: reduce){*{transition:none!important;animation:none!important}}
`;

  /**
   * @param {{ onChoice: (choice: Choice) => void, onVeil?: (open: boolean) => void }} hooks
   */
  function create({ onChoice, onVeil = () => {} }) {
    const host = document.createElement('mindfulness-overlay');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${CSS}</style>
      <div class="whisper" role="status" aria-live="polite"></div>
      <div class="veil" role="dialog" aria-modal="true" aria-label="A pause from the feed" hidden></div>`;
    const whisper = /** @type {HTMLElement} */ (root.querySelector('.whisper'));
    const veil = /** @type {HTMLElement} */ (root.querySelector('.veil'));

    /** @type {number[]} */
    let timers = [];
    // Listeners outside the shadow root, for the card now showing.
    let outside = new AbortController();
    let whisperTimer = 0;
    let veilOpen = false;
    let bodyWasInert = false;
    /** @type {Element | null} */
    let focusBefore = null;

    const later = (fn, ms) => {
      const id = window.setTimeout(fn, ms);
      timers.push(id);
      return id;
    };
    const clearTimers = () => {
      timers.forEach(clearTimeout);
      timers = [];
      outside.abort();
      outside = new AbortController();
    };
    const mount = () => {
      if (!host.isConnected) document.documentElement.append(host);
    };
    /** @param {string} rung @param {string} [card] */
    const stage = (rung, card = '') => {
      host.dataset.rung = rung;
      host.dataset.card = card;
    };

    // Keep the page behind the veil from scrolling or taking focus.
    veil.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    veil.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('keydown', (e) => {
      const ke = /** @type {KeyboardEvent} */ (e);
      if (!veilOpen || ke.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const i = items.indexOf(/** @type {HTMLElement} */ (root.activeElement));
      const next = ke.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
      items[next].focus();
      ke.preventDefault();
    });

    function focusables() {
      return /** @type {HTMLElement[]} */ ([...veil.querySelectorAll('button:not([disabled]), textarea, [tabindex="0"]')]);
    }

    /** @param {HTMLElement | null | undefined} el */
    function focusSoon(el) {
      later(() => el?.focus({ preventScroll: true }), 300);
    }

    function openVeil(depth) {
      clearTimers();
      clearTimeout(whisperTimer);
      whisper.classList.remove('on');
      if (!veilOpen) {
        // Out of the accessibility tree while closed, so an idle dialog never
        // hides the page from a screen reader.
        veil.hidden = false;
        void veil.offsetWidth; // let the fade start from transparent
      }
      veil.className = `veil ${depth} on`;
      if (!veilOpen) {
        veilOpen = true;
        focusBefore = document.activeElement;
        bodyWasInert = !!document.body?.inert;
        if (document.body) document.body.inert = true;
        onVeil(true);
      }
    }

    function close() {
      clearTimers();
      veil.className = 'veil';
      if (veilOpen) {
        veilOpen = false;
        if (document.body) document.body.inert = bodyWasInert;
        if (focusBefore instanceof HTMLElement && focusBefore.isConnected) focusBefore.focus({ preventScroll: true });
        focusBefore = null;
        onVeil(false);
      }
      later(() => {
        if (veilOpen) return;
        veil.replaceChildren();
        veil.hidden = true;
      }, 900);
      stage('');
    }

    /** @param {string} label @param {() => void} fn */
    function quietButton(label, fn) {
      const b = el('button', 'quiet', label);
      b.disabled = true;
      later(() => {
        b.disabled = false;
        b.classList.add('ready');
      }, QUIET_DELAY_MS);
      b.addEventListener('click', fn);
      return b;
    }

    /** @param {string} cls @param {string} label @param {() => void} fn */
    function button(cls, label, fn) {
      const b = el('button', cls, label);
      b.addEventListener('click', fn);
      return b;
    }

    /** @param {Cue} cue */
    function showWhisper(cue) {
      if (veilOpen || !cue.phrase) return;
      whisper.textContent = cue.phrase;
      whisper.classList.add('on');
      stage('whisper');
      clearTimeout(whisperTimer);
      whisperTimer = window.setTimeout(() => {
        whisper.classList.remove('on');
        if (!veilOpen) stage('');
      }, WHISPER_MS);
    }

    /** @param {Cue} cue */
    function showVeil(cue) {
      openVeil('v2');
      stage('veil', 'practices');
      const card = el('div', 'card');
      card.append(el('span', 'signal', cue.signalLine), el('p', 'phrase', cue.phrase));
      const grid = el('div', 'practices');
      for (const [practice, label, hint] of [
        ['breath', 'Breath hold', 'one long hold'],
        ['posture', 'Posture', 'reset the body'],
        ['walk', 'Walk', 'leave the screen'],
        ['journal', 'Journal', 'one line'],
      ]) {
        const b = button('', label, () => takePractice(cue, /** @type {any} */ (practice), card));
        b.append(el('small', '', hint));
        grid.append(b);
      }
      card.append(grid, quietButton('Keep watching', () => {
        onChoice({ type: 'keep-watching' });
        close();
      }));
      veil.replaceChildren(card);
      focusSoon(grid.querySelector('button'));
    }

    /**
     * @param {Cue} cue
     * @param {'breath' | 'posture' | 'walk' | 'journal'} practice
     * @param {HTMLElement} card
     */
    function takePractice(cue, practice, card) {
      if (practice === 'breath') return showPause(cue, true);
      clearTimers();
      stage('veil', practice);
      const d = el('div', 'detail');
      /** @type {HTMLTextAreaElement | null} */
      let journal = null;
      if (practice === 'posture') {
        const ol = el('ol', '');
        for (const line of cue.practices.posture) ol.append(el('li', '', line));
        d.append(ol);
      } else if (practice === 'walk') {
        d.append(el('p', '', cue.practices.walk));
      } else {
        d.append(el('p', '', cue.practices.journal));
        journal = /** @type {HTMLTextAreaElement} */ (el('textarea', ''));
        journal.setAttribute('aria-label', 'Journal line');
        d.append(journal);
      }
      const row = el('div', 'row-btns');
      row.append(button('btn', practice === 'walk' ? 'Going' : 'Done', () => {
        if (practice === 'walk') return leave(cue);
        onChoice({ type: 'practice', practice, ...(journal ? { line: journal.value } : {}) });
        endCard('Thank you.', 'thanks');
      }));
      d.append(row);
      card.replaceChildren(d);
      focusSoon(d.querySelector('textarea, button'));
    }

    /**
     * The top rung, or a breath hold chosen from the veil.
     * @param {Cue} cue
     * @param {boolean} fromVeil
     */
    function showPause(cue, fromVeil) {
      openVeil('v3');
      stage('pause', 'hold');
      const card = el('div', 'card');
      const phrase = fromVeil ? cue.practices.breath : cue.phrase;
      card.append(el('span', 'signal', fromVeil ? 'one long hold' : cue.signalLine), el('p', 'phrase', phrase));

      const ring = el('div', 'ring');
      ring.tabIndex = 0;
      ring.setAttribute('role', 'button');
      ring.setAttribute('aria-label', `Press and hold for ${cue.holdSeconds} seconds while you hold your breath`);
      ring.innerHTML = `<svg viewBox="0 0 180 180" aria-hidden="true"><circle class="ring-bg" cx="90" cy="90" r="${RING_R}"/>`
        + `<circle class="ring-fg" cx="90" cy="90" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg>`
        + `<div class="ring-label"><b></b><span>press and hold<br>while you hold</span></div>`;
      const fg = /** @type {SVGCircleElement} */ (ring.querySelector('.ring-fg'));
      const secs = /** @type {HTMLElement} */ (ring.querySelector('b'));
      const hint = /** @type {HTMLElement} */ (ring.querySelector('.ring-label span'));
      secs.textContent = String(cue.holdSeconds);
      card.append(ring);

      let held = 0;
      let frame = 0;
      let last = 0;
      let holding = false;
      let passed = false;
      const tick = (now) => {
        const dt = (now - last) / 1000;
        last = now;
        // Holding fills the ring; letting go drains it, twice as fast.
        held = holding ? held + dt : Math.max(0, held - dt * 2);
        const f = Math.min(1, held / cue.holdSeconds);
        fg.style.strokeDashoffset = String(RING_C * (1 - f));
        secs.textContent = String(Math.max(0, Math.ceil(cue.holdSeconds - held)));
        if (f >= 1) {
          frame = 0;
          passed = true;
          onChoice({ type: 'practice', practice: 'breath' });
          return showChoice(cue, card);
        }
        frame = holding || held > 0 ? requestAnimationFrame(tick) : 0;
      };
      const start = (e) => {
        e.preventDefault();
        if (holding || passed) return;
        if (e.pointerId != null) ring.setPointerCapture(e.pointerId);
        holding = true;
        ring.classList.add('holding');
        last = performance.now();
        if (!frame) frame = requestAnimationFrame(tick);
      };
      const stop = () => {
        if (!holding) return;
        holding = false;
        ring.classList.remove('holding');
        if (held > 0 && held < cue.holdSeconds) hint.textContent = 'begin again when ready';
      };
      ring.addEventListener('pointerdown', start);
      for (const type of ['pointerup', 'pointerleave', 'pointercancel']) ring.addEventListener(type, stop);
      ring.addEventListener('keydown', (e) => {
        if (e.code === 'Space' || e.key === 'Enter') start(e);
      });
      ring.addEventListener('keyup', (e) => {
        if (e.code === 'Space' || e.key === 'Enter') stop();
      });
      // A hold only counts while the ring has it: focus moving away, the
      // window losing focus or the page hiding all let go.
      ring.addEventListener('blur', stop);
      window.addEventListener('blur', stop, { signal: outside.signal });
      document.addEventListener('visibilitychange', stop, { signal: outside.signal });

      // Invitation only: the choice is offered beside the ring after a moment.
      if (cue.topRung === 'invite' && !fromVeil) {
        const choices = choiceRow(cue);
        choices.classList.add('choices');
        card.append(choices);
        later(() => choices.classList.add('ready'), QUIET_DELAY_MS);
      }
      veil.replaceChildren(card);
      focusSoon(ring);
    }

    /** @param {Cue} cue */
    function choiceRow(cue) {
      const row = el('div', 'row-btns');
      row.append(
        button('btn', 'Step away', () => leave(cue)),
        button('btn ghost', `Back, on purpose · ${cue.windowMinutes} min`, () => {
          onChoice({ type: 'chosen-window' });
          close();
        }),
      );
      return row;
    }

    /** @param {Cue} cue @param {HTMLElement} card */
    function showChoice(cue, card) {
      stage('pause', 'choice');
      card.replaceChildren(el('p', 'phrase', 'Breathe. Now choose.'), choiceRow(cue));
      focusSoon(card.querySelector('button'));
    }

    /** Walk, or Step away: the same act of leaving the screen. @param {Cue} cue */
    function leave(cue) {
      onChoice({ type: 'practice', practice: 'walk' });
      // With walkTab 'closed', the shell closes the tab; until then, or if it
      // can't, the tab waits veiled like the default.
      endCard(cue.walkTab === 'closed' ? 'Go well.' : 'Go. The tab will wait, veiled.', 'leave');
    }

    /** @param {string} message @param {'thanks' | 'leave'} kind */
    function endCard(message, kind) {
      openVeil('v3');
      stage(host.dataset.rung || 'veil', 'end');
      const card = el('div', 'card');
      card.append(el('p', 'end', message));
      if (kind === 'thanks') {
        later(close, THANKS_MS);
      } else {
        card.append(quietButton("I'm back", () => {
          onChoice({ type: 'back' });
          close();
        }));
      }
      veil.replaceChildren(card);
      focusSoon(card.querySelector('button'));
    }

    return {
      /** @param {Cue} cue */
      show(cue) {
        mount();
        if (cue.rung === 'whisper') return showWhisper(cue);
        // Never cut into a practice in progress; a pause may replace an
        // unanswered veil.
        if (veilOpen && !(cue.rung === 'pause' && host.dataset.card === 'practices')) return;
        if (cue.rung === 'veil') return showVeil(cue);
        if (cue.rung === 'pause') return showPause(cue, false);
      },
      close,
      get open() {
        return veilOpen;
      },
    };
  }

  /** @param {string} tag @param {string} cls @param {string} [text] */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  globalThis.mindfulnessOverlay = { create };
})();
