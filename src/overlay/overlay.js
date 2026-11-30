// The look in motion: whisper, veil, pause. DOM only; no extension calls, so
// it works in any browser's content script. Rendered in a closed Shadow DOM
// so a site's CSS can't reach in and ours (overlay.css) can't leak out.
//
// Loaded as a classic content script (they can't be ES modules), it defines
// one name in the extension's isolated world: mindfulnessOverlay.create().
//
//   stage == host element + closed shadow root + whisper line + cover:
//            what every rung draws on
//   cover == the full-screen layer: dim under a veil, dark under a pause
//            and the cards that follow either
//
// The host element carries data-rung and data-card so tests can see which
// rung and which card are up without opening the closed shadow root.

(() => {
  // Bumped whenever create()'s hooks, the cue it reads or what the person
  // does with it change. After an update, an open tab still holds the old
  // copy's global; a newer page script must not pair with it.
  const VERSION = 3;
  if (globalThis.mindfulnessOverlay?.version === VERSION) return;

  // What the shell hands the overlay (a cue) and what it hands back (a
  // choice, a dismissal) are defined in src/core/cue.js. The choices built
  // here use its MESSAGE names; test/core/gate.test.js holds them to it.
  /** @typedef {import('../core/cue.js').Cue} Cue */
  /** @typedef {import('../core/cue.js').Offer} Offer */
  /** @typedef {import('../core/cue.js').Choice} Choice */
  /** @typedef {import('../core/cue.js').Dismissal} Dismissal */
  /**
   * @typedef {{
   *   stylesheet: string,
   *   onChoice: (choice: Choice) => void,
   *   onDismiss?: (dismissal: Dismissal) => void,
   *   onCover?: (open: boolean) => void,
   * }} Hooks
   */

  const WHISPER_MS = 8000;
  const WAIT_MS = 4000; // a waiting button ("Keep watching", "I'm back") can be pressed after this
  const THANKS_MS = 2600;
  const RING_R = 84;
  /** Keys a breath hold never takes: their jobs stay the browser's and the page's. */
  const LEFT_TO_BROWSER = new Set(['Tab', 'Escape', 'Shift', 'CapsLock']);
  const RING_C = 2 * Math.PI * RING_R;

  /** @param {Hooks} hooks */
  function create(hooks) {
    const s = makeStage(hooks);
    return {
      /** @param {Cue} cue */
      show(cue) {
        // Draw nothing until the look has loaded, and nothing at all if it
        // can't: an unstyled cover would hold the page inert behind buttons
        // that can't be clicked.
        s.ready.then((styled) => {
          if (!styled) return;
          s.mount();
          if (cue.rung === 'whisper') return showWhisper(s, cue);
          // Never cut into a practice in progress; a pause may replace an
          // unanswered veil.
          if (s.coverOpen && !(cue.rung === 'pause' && s.host.dataset.card === 'practices')) return;
          if (cue.rung === 'veil') return showVeil(s, cue);
          if (cue.rung === 'pause') return showPause(s, cue, null);
        });
      },
      close: s.close,
      get open() {
        return s.coverOpen;
      },
    };
  }

  // ── the stage ────────────────────────────────────────────────────────────

  /**
   * @param {Hooks} hooks
   */
  function makeStage({ stylesheet, onChoice, onDismiss = () => {}, onCover = () => {} }) {
    const host = document.createElement('mindfulness-overlay');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style></style>
      <div class="whisper" role="status" aria-live="polite"></div>
      <div class="cover" role="dialog" aria-modal="true" aria-label="A pause from the feed" hidden></div>`;
    const style = /** @type {HTMLStyleElement} */ (root.querySelector('style'));
    const whisper = /** @type {HTMLElement} */ (root.querySelector('.whisper'));
    const cover = /** @type {HTMLElement} */ (root.querySelector('.cover'));
    /** @type {Promise<boolean>} whether the look loaded */
    const ready = fetch(stylesheet)
      .then((r) => (r.ok ? r.text() : ''))
      .then((css) => {
        style.textContent = css;
        return css.length > 0;
      })
      .catch(() => false);

    /** @type {number[]} */
    let timers = [];
    // Listeners outside the shadow root, for the card now showing.
    let outside = new AbortController();
    let whisperTimer = 0;
    let coverOpen = false;
    let bodyWasInert = false;
    /** @type {Element | null} */
    let focusBefore = null;

    const s = {
      host,
      root,
      whisper,
      cover,
      ready,
      onChoice,
      onDismiss,
      get coverOpen() {
        return coverOpen;
      },
      /** Aborts when the card now showing goes. */
      get outside() {
        return outside.signal;
      },
      /** @param {() => void} fn @param {number} ms */
      later(fn, ms) {
        const id = window.setTimeout(fn, ms);
        timers.push(id);
        return id;
      },
      clearTimers() {
        timers.forEach(clearTimeout);
        timers = [];
        outside.abort();
        outside = new AbortController();
      },
      /** @param {() => void} fn */
      whisperLater(fn) {
        clearTimeout(whisperTimer);
        whisperTimer = window.setTimeout(fn, WHISPER_MS);
      },
      mount() {
        if (!host.isConnected) document.documentElement.append(host);
      },
      /** @param {string} rung @param {string} [card] */
      mark(rung, card = '') {
        host.dataset.rung = rung;
        host.dataset.card = card;
      },
      /** @param {HTMLElement | null | undefined} el */
      focusSoon(el) {
        s.later(() => el?.focus({ preventScroll: true }), 300);
      },
      /** @param {'dim' | 'dark'} depth */
      openCover(depth) {
        s.clearTimers();
        clearTimeout(whisperTimer);
        whisper.classList.remove('on');
        if (!coverOpen) {
          // Out of the accessibility tree while closed, so an idle dialog never
          // hides the page from a screen reader.
          cover.hidden = false;
          void cover.offsetWidth; // let the fade start from transparent
        }
        cover.className = `cover ${depth} on`;
        if (!coverOpen) {
          coverOpen = true;
          focusBefore = document.activeElement;
          bodyWasInert = !!document.body?.inert;
          if (document.body) document.body.inert = true;
          onCover(true);
        }
      },
      close() {
        s.clearTimers();
        cover.className = 'cover';
        if (coverOpen) {
          coverOpen = false;
          if (document.body) document.body.inert = bodyWasInert;
          if (focusBefore instanceof HTMLElement && focusBefore.isConnected) focusBefore.focus({ preventScroll: true });
          focusBefore = null;
          onCover(false);
        }
        s.later(() => {
          if (coverOpen) return;
          cover.replaceChildren();
          cover.hidden = true;
        }, 900);
        s.mark('');
      },
    };

    // Keep the page behind the cover from scrolling or taking focus.
    cover.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    cover.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('keydown', (e) => {
      const ke = /** @type {KeyboardEvent} */ (e);
      if (!coverOpen || ke.key !== 'Tab') return;
      const items = /** @type {HTMLElement[]} */ ([...cover.querySelectorAll('button:not([disabled]), textarea, [tabindex="0"]')]);
      if (!items.length) return;
      const i = items.indexOf(/** @type {HTMLElement} */ (root.activeElement));
      const next = ke.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
      items[next].focus();
      ke.preventDefault();
    });

    return s;
  }

  /** @typedef {ReturnType<typeof makeStage>} Stage */

  // ── whisper ──────────────────────────────────────────────────────────────

  /** @param {Stage} s @param {Cue} cue */
  function showWhisper(s, cue) {
    if (s.coverOpen || !cue.phrase) return;
    s.whisper.textContent = cue.phrase;
    s.whisper.classList.add('on');
    s.mark('whisper');
    s.whisperLater(() => {
      s.whisper.classList.remove('on');
      if (!s.coverOpen) s.mark('');
    });
  }

  // ── veil ─────────────────────────────────────────────────────────────────

  /** @param {Stage} s @param {Cue} cue */
  function showVeil(s, cue) {
    s.openCover('dim');
    s.mark('veil', 'practices');
    const card = el('div', 'card');
    card.append(el('span', 'signal', cue.signalLine), el('p', 'phrase', cue.phrase));
    const grid = el('div', 'practices');
    for (const offer of cue.offers) {
      const b = button('', offer.label, () => takePractice(s, cue, offer, card));
      b.append(el('small', '', offer.hint));
      grid.append(b);
    }
    card.append(grid, waitingButton(s, 'Keep watching', () => {
      s.onDismiss('keep-watching');
      s.close();
    }));
    s.cover.replaceChildren(card);
    s.focusSoon(grid.querySelector('button'));
  }

  /** @param {Stage} s @param {Cue} cue @param {Offer} offer @param {HTMLElement} card */
  function takePractice(s, cue, offer, card) {
    const { practice, lines } = offer;
    if (practice === 'breath') return showPause(s, cue, offer);
    s.clearTimers();
    s.mark('veil', practice);
    const d = el('div', 'detail');
    /** @type {HTMLTextAreaElement | null} */
    let journal = null;
    if (practice === 'posture') {
      const ol = el('ol', '');
      for (const line of lines) ol.append(el('li', '', line));
      d.append(ol);
    } else {
      d.append(el('p', '', lines[0] ?? ''));
    }
    if (practice === 'journal') {
      journal = /** @type {HTMLTextAreaElement} */ (el('textarea', ''));
      journal.setAttribute('aria-label', 'Journal line');
      d.append(journal);
    }
    const row = el('div', 'row-btns');
    row.append(button('btn', practice === 'walk' ? 'Going' : 'Done', () => {
      if (practice === 'walk') return leave(s, cue);
      s.onChoice({ type: 'practice', practice, ...(journal ? { line: journal.value } : {}) });
      endCard(s, 'thanks', cue.moments.thanks);
    }));
    d.append(row);
    card.replaceChildren(d);
    s.focusSoon(d.querySelector('textarea, button'));
  }

  // ── pause ────────────────────────────────────────────────────────────────

  /**
   * The top rung, or the breath hold offered on the veil.
   * @param {Stage} s
   * @param {Cue} cue
   * @param {Offer | null} breath  the offer taken from the veil, or null for the rung
   */
  function showPause(s, cue, breath) {
    s.openCover('dark');
    s.mark('pause', 'hold');
    const card = el('div', 'card');
    card.append(
      el('span', 'signal', breath ? breath.hint : cue.signalLine),
      el('p', 'phrase', breath ? breath.lines[0] ?? '' : cue.phrase),
      holdRing(s, cue.holdSeconds, () => {
        s.onChoice({ type: 'practice', practice: 'breath' });
        showChoice(s, cue, card);
      }),
    );
    // Invitation only: the choice is offered beside the ring after a moment.
    if (cue.topRung === 'invite' && !breath) {
      const choices = choiceRow(s, cue);
      choices.classList.add('choices');
      card.append(choices);
      s.later(() => choices.classList.add('ready'), WAIT_MS);
    }
    s.cover.replaceChildren(card);
    s.focusSoon(card.querySelector('.ring'));
  }

  /**
   * Hold for a breath: hold any key, or press and hold the ring. Holding fills
   * the ring; letting go drains it, twice as fast.
   *
   * A hold is owned by what started it, the pointer or one key, and only its
   * own release ends it; a key's auto-repeat neither starts nor speeds one.
   * Focus moving off a control in the overlay, the window losing focus or
   * the page hiding let go too.
   *
   * Keys are heard on the window, in its capture phase, while the ring is up:
   * the person needn't focus the ring first, and the keys of a hold don't
   * reach the site's own shortcuts on its document. Tab and Escape keep their
   * jobs, as do Space and Enter on a focused button; Shift, Caps Lock, the
   * function keys and any key with Ctrl, Alt or Cmd are left to the browser.
   * Which key is held is never kept past the hold or sent anywhere.
   * @param {Stage} s
   * @param {number} seconds
   * @param {() => void} onPassed
   */
  function holdRing(s, seconds, onPassed) {
    const ring = el('div', 'ring');
    ring.tabIndex = 0;
    ring.setAttribute('role', 'button');
    ring.setAttribute('aria-label', `Hold any key, or press and hold, for ${seconds} seconds while you hold your breath`);
    ring.innerHTML = `<svg viewBox="0 0 180 180" aria-hidden="true"><circle class="ring-bg" cx="90" cy="90" r="${RING_R}"/>`
      + `<circle class="ring-fg" cx="90" cy="90" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg>`
      + `<div class="ring-label"><b></b><span>hold any key<br>or press and hold<br>while you hold</span></div>`;
    const fg = /** @type {SVGCircleElement} */ (ring.querySelector('.ring-fg'));
    const secs = /** @type {HTMLElement} */ (ring.querySelector('b'));
    const hint = /** @type {HTMLElement} */ (ring.querySelector('.ring-label span'));
    secs.textContent = String(seconds);

    let held = 0;
    let frame = 0;
    let last = 0;
    let passed = false;
    /**
     * What owns the hold: 'pointer', or the held key's code; '' for none. It
     * outlives the filling (a hold let go by focus moving, or passed) until
     * that key comes up, so the key's repeats can't press the button that
     * has focus next, and no other key can start a hold meanwhile.
     * @type {string}
     */
    let owner = '';
    let filling = false;
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      held = filling ? held + dt : Math.max(0, held - dt * 2);
      const f = Math.min(1, held / seconds);
      fg.style.strokeDashoffset = String(RING_C * (1 - f));
      secs.textContent = String(Math.max(0, Math.ceil(seconds - held)));
      if (f >= 1) {
        frame = 0;
        filling = false;
        passed = true;
        return onPassed();
      }
      frame = filling || held > 0 ? requestAnimationFrame(tick) : 0;
    };
    /** @param {string} who */
    const start = (who) => {
      if (owner || passed) return;
      owner = who;
      filling = true;
      ring.classList.add('holding');
      last = performance.now();
      if (!frame) frame = requestAnimationFrame(tick);
    };
    /** The ring drains; the owner, if any, still owns its key. */
    const letGo = () => {
      if (!filling) return;
      filling = false;
      ring.classList.remove('holding');
      if (held > 0) hint.textContent = 'begin again when ready';
    };
    /** The hold is over: the owner let go, or the window or page did. */
    const end = () => {
      letGo();
      owner = '';
    };

    ring.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (owner || passed) return;
      ring.setPointerCapture(e.pointerId);
      start('pointer');
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) {
      ring.addEventListener(type, () => owner === 'pointer' && end());
    }

    /** Which key, by its place on the keyboard; by name, any case, if it has none. @param {KeyboardEvent} e */
    const keyOf = (e) => e.code || e.key.toLowerCase();
    /** @param {KeyboardEvent} e */
    const chord = (e) => e.ctrlKey || e.altKey || e.metaKey;
    /** Is this key the hold's to hear? @param {KeyboardEvent} e */
    const heard = (e) => {
      if (passed || chord(e) || LEFT_TO_BROWSER.has(e.key) || /^F\d+$/.test(e.key)) return false;
      const focused = s.root.activeElement;
      const presses = e.code === 'Space' || e.key === 'Enter';
      return !(presses && focused !== ring && focused?.matches('button'));
    };
    // Keys whose keydown the hold kept from the page: only their keyups are
    // kept too, so the page never misses the keyup of a key it saw go down.
    /** @type {Set<string>} */
    const kept = new Set();
    /** @param {KeyboardEvent} e */
    const swallow = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    /** @param {KeyboardEvent} e */
    const keep = (e) => {
      swallow(e);
      kept.add(keyOf(e));
    };
    const listen = { capture: true, signal: s.outside };
    window.addEventListener('keydown', (e) => {
      // A chord ends a key's hold: on a Mac, a key let go while Cmd is down
      // sends no keyup, and the hold would run on with nothing held.
      if (owner && owner !== 'pointer' && chord(e)) {
        kept.delete(owner); // its keyup may never come
        return end();
      }
      if (owner && keyOf(e) === owner) return keep(e);
      if (!heard(e)) return;
      keep(e);
      if (!e.repeat) start(keyOf(e));
    }, listen);
    window.addEventListener('keyup', (e) => {
      if (!kept.delete(keyOf(e))) return;
      swallow(e);
      if (keyOf(e) === owner) end();
    }, listen);
    // Focus moving lets a key's hold go; a press on the ring moves focus to
    // it, which must not let go of the press itself.
    s.root.addEventListener('focusout', () => owner === 'pointer' || letGo(), { signal: s.outside });
    window.addEventListener('blur', end, { signal: s.outside });
    document.addEventListener('visibilitychange', end, { signal: s.outside });
    return ring;
  }

  /** @param {Stage} s @param {Cue} cue @param {HTMLElement} card */
  function showChoice(s, cue, card) {
    s.mark('pause', 'choice');
    card.replaceChildren(el('p', 'phrase', cue.moments.choose), choiceRow(s, cue));
    s.focusSoon(card.querySelector('button'));
  }

  /** @param {Stage} s @param {Cue} cue */
  function choiceRow(s, cue) {
    const row = el('div', 'row-btns');
    row.append(
      button('btn', 'Step away', () => leave(s, cue)),
      button('btn ghost', `Back, on purpose · ${cue.windowMinutes} min`, () => {
        s.onChoice({ type: 'chosen-window' });
        s.onDismiss('on-purpose');
        s.close();
      }),
    );
    return row;
  }

  // ── leaving, and thanks ──────────────────────────────────────────────────

  /** Walk, or Step away: the same act of leaving the screen. @param {Stage} s @param {Cue} cue */
  function leave(s, cue) {
    s.onChoice({ type: 'practice', practice: 'walk' });
    // With walkTab 'closed', the shell closes the tab; until then, or if it
    // can't, the tab waits under the cover like the default.
    endCard(s, 'leave', cue.moments.leave, cue.walkTab === 'closed' ? '' : 'the tab will wait, veiled');
  }

  /**
   * The last card: thanks closes itself; leave waits for you to come back.
   * @param {Stage} s
   * @param {'thanks' | 'leave'} kind
   * @param {string} line  your words for the moment
   * @param {string} [note]  fixed text under it
   */
  function endCard(s, kind, line, note = '') {
    s.openCover('dark');
    s.mark(s.host.dataset.rung || 'veil', 'end');
    const card = el('div', 'card');
    card.append(el('p', 'end', line));
    if (note) card.append(el('span', 'signal', note));
    if (kind === 'leave') card.append(waitingButton(s, "I'm back", s.close));
    else s.later(s.close, THANKS_MS);
    s.cover.replaceChildren(card);
    s.focusSoon(card.querySelector('button'));
  }

  // ── small parts ──────────────────────────────────────────────────────────

  /** A quiet button that can be pressed only after a wait. @param {Stage} s @param {string} label @param {() => void} fn */
  function waitingButton(s, label, fn) {
    const b = el('button', 'waiting', label);
    b.disabled = true;
    s.later(() => {
      b.disabled = false;
      b.classList.add('ready');
    }, WAIT_MS);
    b.addEventListener('click', fn);
    return b;
  }

  /** @param {string} cls @param {string} label @param {() => void} fn */
  function button(cls, label, fn) {
    const b = el('button', cls, label);
    b.addEventListener('click', fn);
    return b;
  }

  /** @param {string} tag @param {string} cls @param {string} [text] */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  globalThis.mindfulnessOverlay = { version: VERSION, create };
})();
