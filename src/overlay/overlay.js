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
  const VERSION = 7;
  if (globalThis.mindfulnessOverlay?.version === VERSION) return;

  // What the shell hands the overlay (a cue) and what it hands back (a
  // choice, a dismissal) are defined in src/core/cue.js. The choices built
  // here use its MESSAGE names; test/core/gate.test.js holds them to it.
  /** @typedef {import('../core/cue.js').Cue} Cue */
  /** @typedef {import('../core/cue.js').Offer} Offer */
  /** @typedef {import('../core/vocabulary.js').Practice} Practice */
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
  /**
   * The latch's fixed text, all in one place, so rewording it is one edit.
   * hint: the line under the ring. mark: on the ring while latched. on, off:
   * what the live region says as the latch takes, and as it ends.
   */
  const LATCH = Object.freeze({ hint: 'Shift to go hands free', mark: 'hands free', on: 'hands free', off: 'let go' });

  // ── the gate ─────────────────────────────────────────────────────────────

  /**
   * What ships: a cue from an all-default shell, before any words. The cue
   * comes from the service worker, which can be an older version than this
   * page (#12), so every cue is settled against this at the gate: a field
   * it lacks, or holds in another kind, takes what ships. One rule, so the
   * rest of the overlay reads a whole cue. test/core/settle.test.js holds
   * it to what cue.js builds and settings.js ships.
   *
   * A list ([shape]) settles each item against its one shape; a missing
   * list is empty.
   */
  const SHIPPED = Object.freeze({
    rung: 'whisper',
    phrase: '',
    signalLine: '',
    offers: [{ practice: 'breath', label: '', hint: '', cardHint: '', lines: [''] }],
    moments: { choose: '', thanks: '', leave: '' },
    holdSeconds: 15,
    windowMinutes: 15,
    topRung: 'hold',
    afterwards: { breath: 'choose', posture: 'back', walk: 'veiled', journal: 'back' },
    featured: 'breath',
    kept: 0,
    keepWaitSeconds: 4,
  });

  /**
   * @param {unknown} value  what arrived
   * @param {unknown} shape  what ships in its place
   * @returns {any}
   */
  function settle(value, shape) {
    if (Array.isArray(shape)) return Array.isArray(value) ? value.map((item) => settle(item, shape[0])) : [];
    if (shape && typeof shape === 'object') {
      const given = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      return Object.fromEntries([...Object.keys(given), ...Object.keys(shape)].map((k) => [k, k in shape ? settle(given[k], shape[k]) : given[k]]));
    }
    return typeof value === typeof shape ? value : shape;
  }

  /** @param {unknown} cue @returns {Cue} */
  const settleCue = (cue) => settle(cue, SHIPPED);

  /** @param {Hooks} hooks */
  function create(hooks) {
    const s = makeStage(hooks);
    return {
      /**
       * drawn: it is on the page. declined: the page is busy with a card it
       * won't cut into (or a whisper has no words). unready: the overlay's
       * look couldn't load, so it draws nothing.
       * @param {unknown} sent  a cue, from a shell of any version
       * @returns {Promise<'drawn' | 'declined' | 'unready'>}
       */
      show(sent) {
        const cue = settleCue(sent);
        // Draw nothing until the look has loaded, and nothing at all if it
        // can't: an unstyled cover would hold the page inert behind buttons
        // that can't be clicked.
        return s.ready.then((styled) => {
          if (!styled) return 'unready';
          s.mount();
          if (cue.rung === 'whisper') return showWhisper(s, cue) ? 'drawn' : 'declined';
          // Never cut into a practice in progress; a pause may replace an
          // unanswered veil.
          if (s.coverOpen && !(cue.rung === 'pause' && s.host.dataset.card === 'practices')) return 'declined';
          if (cue.rung === 'veil') showVeil(s, cue);
          else showPause(s, cue, null);
          return 'drawn';
        });
      },
      close: s.close,
      /** Off the page for good: the extension this copy belonged to is gone. */
      remove() {
        s.close();
        s.host.remove();
      },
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
      /**
       * Say a word through the stage's one live region, the whisper's, without
       * drawing it. Said under a cover, where no whisper shows; close() takes
       * it back.
       * @param {string} text
       */
      say(text) {
        if (!whisper.classList.contains('on')) whisper.textContent = text;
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
          if (!whisper.classList.contains('on')) whisper.textContent = ''; // a word said under the cover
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

    // While the cover is up, the site's listeners on its document (and
    // below) hear no key but those the browser keeps: Tab, Escape, and chords
    // with Ctrl, Alt or Cmd (#9). A site's own capture listener on the
    // window, if it was added first, still runs first. Only the
    // event's way to the site's listeners is stopped, never what the key
    // does, so typing a journal line and pressing a button still work, and
    // the overlay's own listeners on the window still hear it. A keyup is
    // kept from the site only if its keydown was, so the site never misses
    // the release of a key it saw go down.
    /** @type {Set<string>} */
    const keptFromSite = new Set();
    /** @param {KeyboardEvent} e */
    const keyName = (e) => e.code || e.key.toLowerCase();
    /** @param {KeyboardEvent} e */
    const browserKeeps = (e) => e.key === 'Tab' || e.key === 'Escape' || e.ctrlKey || e.altKey || e.metaKey;
    for (const type of ['keydown', 'keypress']) {
      window.addEventListener(type, (e) => {
        const ke = /** @type {KeyboardEvent} */ (e);
        if (!coverOpen || browserKeeps(ke)) return;
        ke.stopPropagation();
        keptFromSite.add(keyName(ke));
      }, { capture: true });
    }
    window.addEventListener('keyup', (e) => {
      if (keptFromSite.delete(keyName(/** @type {KeyboardEvent} */ (e)))) e.stopPropagation();
    }, { capture: true });
    // A key let go while the window is elsewhere sends no keyup here.
    window.addEventListener('blur', () => keptFromSite.clear());

    return s;
  }

  /** @typedef {ReturnType<typeof makeStage>} Stage */

  // ── whisper ──────────────────────────────────────────────────────────────

  /** @param {Stage} s @param {Cue} cue */
  function showWhisper(s, cue) {
    if (s.coverOpen || !cue.phrase) return false;
    s.whisper.textContent = cue.phrase;
    s.whisper.classList.add('on');
    s.mark('whisper');
    s.whisperLater(() => {
      s.whisper.classList.remove('on');
      if (!s.coverOpen) s.mark('');
    });
    return true;
  }

  // ── veil ─────────────────────────────────────────────────────────────────

  /**
   * One practice featured, with its icon, its words and a one-line action;
   * the other three beside it as small icons, one tap each. Keep watching is
   * always offered, after a wait that grows with each one in this run.
   * @param {Stage} s @param {Cue} cue
   */
  function showVeil(s, cue) {
    s.openCover('dim');
    s.mark('veil', 'practices');
    const featured = cue.offers.find((o) => o.practice === cue.featured) ?? cue.offers[0];
    s.host.dataset.featured = featured.practice;
    const card = el('div', 'card');
    card.append(el('span', 'signal', cue.signalLine), el('p', 'phrase', cue.phrase));
    const feature = button('feature', '', () => takePractice(s, cue, featured, card));
    const text = el('span', 'feature-text');
    text.append(el('span', 'label', featured.label), el('span', 'words', featured.lines[0] ?? ''), el('span', 'action', featured.hint));
    feature.append(icon(featured.practice), text);
    const others = el('div', 'others');
    for (const offer of cue.offers) {
      if (offer === featured) continue;
      const b = button('', '', () => takePractice(s, cue, offer, card));
      b.append(icon(offer.practice), el('span', '', offer.label));
      others.append(b);
    }
    card.append(feature, others, keepWatching(s, cue));
    s.cover.replaceChildren(card);
    s.focusSoon(feature);
  }

  /**
   * Keep watching: always there, dearer each time in the same run. It crosses
   * to the shell as a choice (one more in the run) and leaves as a dismissal.
   * @param {Stage} s @param {Cue} cue
   */
  function keepWatching(s, cue) {
    const row = el('div', 'keep');
    const tick = el('span', 'tick');
    const b = waitingButton(s, 'Keep watching', () => {
      s.onChoice({ type: 'keep-watching' });
      s.onDismiss('keep-watching');
      s.close();
    }, cue.keepWaitSeconds * 1000);
    // Each second's text is timed from the start, so the count can't drift
    // from the button's own wait.
    const wait = cue.keepWaitSeconds;
    for (let i = 0; i <= wait; i++) {
      const left = wait - i;
      s.later(() => (tick.textContent = left > 0 ? `${left}s` : cue.kept ? `kept watching ${cue.kept}× this run` : ''), i * 1000);
    }
    tick.textContent = `${wait}s`;
    row.append(b, tick);
    return row;
  }

  /** @param {Stage} s @param {Cue} cue @param {Offer} offer @param {HTMLElement} card */
  function takePractice(s, cue, offer, card) {
    const { practice, lines } = offer;
    if (practice === 'breath') return showPause(s, cue, offer);
    s.clearTimers();
    s.mark('veil', practice);
    const d = el('div', 'detail');
    d.append(icon(practice));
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
    /** Done, or for a journal, Open in Obsidian: the practice is taken either way. @param {'obsidian'} [openIn] */
    const done = (openIn) => {
      s.onChoice({ type: 'practice', practice, ...(journal ? { line: journal.value } : {}), ...(openIn ? { openIn } : {}) });
      // After Open in Obsidian the shell doesn't close the tab, so close waits veiled.
      if (openIn && cue.afterwards[practice] === 'close') return leaving(s, cue, 'veiled');
      afterwards(s, cue, practice);
    };
    row.append(button('btn', practice === 'walk' ? 'Going' : 'Done', () => done()));
    if (journal) row.append(button('btn ghost', 'Open in Obsidian', () => done('obsidian')));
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
      el('span', 'signal', breath ? breath.cardHint : cue.signalLine),
      el('p', 'phrase', breath ? breath.lines[0] ?? '' : cue.phrase),
      holdRing(s, cue.holdSeconds, (latched) => {
        s.onChoice({ type: 'practice', practice: 'breath', ...(latched ? { latched: true } : {}) });
        afterwards(s, cue, 'breath');
      }),
      latchHint(),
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

  /** The line under the ring. Hidden from screen readers: the ring's own label says it. */
  function latchHint() {
    const hint = el('span', 'signal', LATCH.hint);
    hint.setAttribute('aria-hidden', 'true');
    return hint;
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
   *
   * A key's hold can be latched: a fresh Shift while it fills clips it, like
   * the clip on a petrol pump, and it fills on with no key held. Any fresh
   * keydown unclips it and starts no hold of its own: if the hold's own key
   * is still down, the hold is that key's again; otherwise the ring drains.
   * A press on the stage unclips it and lets it go, wherever it lands: a
   * press moves focus, which lets a key's hold go. Leaving lets a latched
   * hold go as it does a held one. A pointer's hold has no latch.
   * @param {Stage} s
   * @param {number} seconds
   * @param {(latched: boolean) => void} onPassed  latched: it passed hands free
   */
  function holdRing(s, seconds, onPassed) {
    const ring = el('div', 'ring');
    ring.tabIndex = 0;
    ring.setAttribute('role', 'button');
    ring.setAttribute('aria-label', `Hold any key, or press and hold, for ${seconds} seconds while you hold your breath; ${LATCH.hint}`);
    ring.innerHTML = `<svg viewBox="0 0 180 180" aria-hidden="true"><circle class="ring-bg" cx="90" cy="90" r="${RING_R}"/>`
      + `<circle class="ring-fg" cx="90" cy="90" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg>`
      + `<div class="ring-label"><b></b><span>hold any key<br>or press and hold<br>while you hold</span><i class="latch"></i></div>`;
    const fg = /** @type {SVGCircleElement} */ (ring.querySelector('.ring-fg'));
    const secs = /** @type {HTMLElement} */ (ring.querySelector('b'));
    const hint = /** @type {HTMLElement} */ (ring.querySelector('.ring-label span'));
    secs.textContent = String(seconds);
    /** @type {HTMLElement} */ (ring.querySelector('.latch')).textContent = LATCH.mark;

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
    /**
     * latched == a key's hold, clipped by Shift: it fills with no key held.
     * While latched, the owner's release leaves the hold ownerless (owner '')
     * rather than ending it.
     */
    let latched = false;
    /** @param {boolean} on */
    const setLatched = (on) => {
      if (latched === on) return;
      latched = on;
      ring.classList.toggle('latched', on);
      s.say(on ? LATCH.on : LATCH.off);
    };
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
        const hadLatch = latched;
        latched = false; // passed, not let go: nothing to say
        ring.classList.remove('latched');
        return onPassed(hadLatch);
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
      setLatched(false);
      ring.classList.remove('holding');
      if (held > 0) hint.textContent = 'begin again when ready';
    };
    /** The hold is over: the owner let go, or the window or page did. */
    const end = () => {
      letGo();
      owner = '';
    };
    /** Unclip: the hold is its own key's again if that is still down; else the ring drains. */
    const unlatch = () => {
      setLatched(false);
      if (!owner) letGo();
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
      if (chord(e) && (latched || (owner && owner !== 'pointer'))) {
        kept.delete(owner); // its keyup may never come
        return end();
      }
      // Any fresh key unclips a latch and starts no hold of its own. A key
      // the hold would hear is kept, as a hold's key is; the rest keep their jobs.
      if (latched && !e.repeat) {
        unlatch();
        if (heard(e)) keep(e);
        return;
      }
      if (owner && keyOf(e) === owner) return keep(e);
      if (e.key === 'Shift') {
        if (!e.repeat && filling && owner && owner !== 'pointer') setLatched(true);
        return;
      }
      if (!heard(e)) return;
      keep(e);
      if (!e.repeat) start(keyOf(e));
    }, listen);
    window.addEventListener('keyup', (e) => {
      if (!kept.delete(keyOf(e))) return;
      swallow(e);
      if (keyOf(e) !== owner) return;
      if (latched) owner = '';
      else end();
    }, listen);
    // A press anywhere on the stage lets a latch go, and is not a hold of its
    // own: it stops here, ahead of the ring's own listener. The ring drains
    // even if the hold's key is still down, as when focus moves; the key
    // still owns its keyup.
    s.root.addEventListener('pointerdown', (e) => {
      if (!latched) return;
      e.stopPropagation();
      letGo();
    }, { capture: true, signal: s.outside });
    // Focus moving lets a key's hold go; a press on the ring moves focus to
    // it, which must not let go of the press itself.
    s.root.addEventListener('focusout', () => owner === 'pointer' || letGo(), { signal: s.outside });
    // The card going (clearTimers aborts s.outside, with the timers) stops
    // the ring too: a frame already asked for would fill on under the next
    // card and pass a breath there (#19).
    s.outside.addEventListener('abort', () => {
      cancelAnimationFrame(frame);
      frame = 0;
      filling = false;
    }, { once: true });
    window.addEventListener('blur', end, { signal: s.outside });
    document.addEventListener('visibilitychange', end, { signal: s.outside });
    return ring;
  }

  /**
   * Step away, or Back on purpose. After a held breath the cover is already
   * dark, and it is not opened again: that would drop the hold's listeners
   * while its key may still be down (holdRing).
   * @param {Stage} s @param {Cue} cue
   */
  function showChoice(s, cue) {
    if (!s.cover.classList.contains('dark')) s.openCover('dark');
    s.mark(s.host.dataset.rung || 'pause', 'choice');
    const card = el('div', 'card');
    card.append(el('p', 'phrase', cue.moments.choose), choiceRow(s, cue));
    s.cover.replaceChildren(card);
    s.focusSoon(card.querySelector('button'));
  }

  /** @param {Stage} s @param {Cue} cue */
  function choiceRow(s, cue) {
    const row = el('div', 'row-btns');
    row.append(
      button('btn', 'Step away', () => stepAway(s, cue)),
      button('btn ghost', `Back, on purpose · ${cue.windowMinutes} min`, () => {
        s.onChoice({ type: 'chosen-window' });
        s.onDismiss('on-purpose');
        s.close();
      }),
    );
    return row;
  }

  // ── afterwards, leaving, and thanks ──────────────────────────────────────

  /**
   * A practice is done (the shell has it, and every signal starts over):
   * what the page does now is that practice's afterwards.
   * @param {Stage} s @param {Cue} cue @param {Practice} practice
   */
  function afterwards(s, cue, practice) {
    const next = cue.afterwards[practice];
    if (next === 'choose') return showChoice(s, cue);
    if (next === 'back') return endCard(s, 'thanks', cue.moments.thanks);
    leaving(s, cue, next);
  }

  /**
   * Step away, after a pause: leaving, as a walk. It follows walk's
   * afterwards where that leaves the screen (close), and otherwise waits
   * veiled: back or choose would not be leaving.
   * @param {Stage} s @param {Cue} cue
   */
  function stepAway(s, cue) {
    // The breath is over, held or not: on an invitation-only pause, Step away
    // can come before a hold or in the middle of one, and the ring must not go
    // on listening or filling under the card that follows (endCard keeps a
    // dark cover as it is): clearTimers drops its listeners and its frame (#19).
    s.clearTimers();
    s.onChoice({ type: 'practice', practice: 'walk' });
    leaving(s, cue, cue.afterwards.walk === 'close' ? 'close' : 'veiled');
  }

  /**
   * The page waits under the cover, or the shell closes the tab; until it
   * does, or if it can't, the tab waits the same way.
   * @param {Stage} s @param {Cue} cue @param {'veiled' | 'close'} how
   */
  function leaving(s, cue, how) {
    endCard(s, 'leave', cue.moments.leave, how === 'veiled' ? 'the tab will wait, veiled' : '');
  }

  /**
   * The last card: thanks closes itself; leave waits for you to come back.
   * @param {Stage} s
   * @param {'thanks' | 'leave'} kind
   * @param {string} line  your words for the moment
   * @param {string} [note]  fixed text under it
   */
  function endCard(s, kind, line, note = '') {
    // Not reopened when already dark: after a held breath, the hold's key may
    // still be down (see showChoice).
    if (!s.cover.classList.contains('dark')) s.openCover('dark');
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

  /**
   * The four practices, as thin line drawings on a 24-unit grid. Strokes take
   * the colour around them; overlay.css sets their weight per size, so each
   * reads at 24px and at 44px. Fixed markup, never built from words.
   * @type {Readonly<Record<Practice, string>>}
   */
  const ICONS = Object.freeze({
    breath: '<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 13h15a3 3 0 1 1-3 3"/><path d="M3 17h6"/>',
    posture: '<circle cx="12" cy="4" r="2.2"/><path d="M12 7v7.5M6.5 9.5h11M12 14.5l-3.5 6.5M12 14.5l3.5 6.5"/>',
    walk: '<circle cx="14" cy="4" r="2.2"/><path d="M13 7l-2 6.5 3.5 3.5 .5 4M11 13.5l-3.5 7.5M12.5 8.5l3.5 3M12.5 8.5l-4 2.5"/>',
    journal: '<path d="M5 4h10a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M9 8h5M9 11h4"/><path d="M20 5l-6 9-1.5 2.5L15 15l6-9z"/>',
  });

  /** @param {Practice} practice */
  function icon(practice) {
    const span = el('span', 'icon');
    span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[practice]}</svg>`;
    return span;
  }

  /**
   * A quiet button that can be pressed only after a wait.
   * @param {Stage} s @param {string} label @param {() => void} fn @param {number} [ms]
   */
  function waitingButton(s, label, fn, ms = WAIT_MS) {
    const b = el('button', 'waiting', label);
    b.disabled = true;
    s.later(() => {
      b.disabled = false;
      b.classList.add('ready');
    }, ms);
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

  globalThis.mindfulnessOverlay = { version: VERSION, create, settleCue };
})();
