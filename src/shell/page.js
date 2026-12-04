// The shell's page side: a content script on watched sites only.
//
// It tells the background whether this tab has attention (visible and
// focused), shows the cues the background sends, and hands back what the
// person chose. The messages are named in src/core/cue.js (MESSAGE); as a
// classic script it can't import them, so test/core/gate.test.js holds the
// names used here to that list. It reads nothing from the page: no titles,
// text or keys. Video elements are only paused under the cover and resumed
// when the cover is dismissed back to the page. Once the extension it came
// from reloads, it stands down: its overlay leaves the page, and the new copy
// takes over.

(() => {
  // Already running here, and still connected? Then this is a repeat injection.
  if (globalThis.mindfulnessPage?.runtime?.id) return;
  const runtime = chrome.runtime;
  globalThis.mindfulnessPage = { runtime };

  // After the extension reloads, the old copy is still on the page, in a
  // world of its own, with no one to talk to. Where its overlay is on the
  // page, this copy says it has arrived, on the page's document, which both
  // can hear; every copy that hears it asks whether its own extension is
  // still there (live()), so only a copy that is truly orphaned stands down,
  // whoever sent the word. With no overlay on the page there is nothing to
  // take down, and no word, so a page learns nothing it couldn't already see:
  // the old copy stands down at its next event.
  const ARRIVED = 'mindfulness-overlay-arrived';
  /** Aborts when this copy stands down: every listener it added goes. */
  const listening = new AbortController();
  const on = { signal: listening.signal };

  /** @type {HTMLMediaElement[]} */
  let paused = [];

  /** @typedef {import('../core/cue.js').Message} Message */

  const overlay = globalThis.mindfulnessOverlay.create({
    stylesheet: runtime.getURL('src/overlay/overlay.css'),
    onChoice: send,
    onDismiss: resumeMedia,
    onCover(open) {
      if (open) pauseMedia();
    },
  });

  function pauseMedia() {
    for (const m of document.querySelectorAll('video, audio')) {
      const media = /** @type {HTMLMediaElement} */ (m);
      if (!media.paused) {
        media.pause();
        paused.push(media);
      }
    }
  }

  function resumeMedia() {
    for (const media of paused) if (media.isConnected) media.play().catch(() => {});
    paused = [];
  }

  /**
   * Is the extension this copy came from still there? Once it was reloaded or
   * removed, this copy has no one to talk to: it takes its overlay off the
   * page and stops listening, quietly.
   */
  function live() {
    if (runtime?.id) return true;
    standDown();
    return false;
  }

  function standDown() {
    if (listening.signal.aborted) return;
    listening.abort();
    overlay.remove();
  }

  /** @param {Message} message */
  function send(message) {
    if (!live()) return;
    try {
      runtime.sendMessage(message).catch(() => {});
    } catch {
      live(); // it throws only once the extension is gone
    }
  }

  /** @type {boolean | null} */
  let attending = null;
  /** @param {boolean} [leaving]  the page is going away: attention ends */
  function report(leaving = false) {
    const now = !leaving && document.visibilityState === 'visible' && document.hasFocus();
    if (now === attending) return;
    // A minute cut short by looking away is sent while it still counts.
    if (!now && attending) flushScroll();
    if (now && !attending) counting = performance.now();
    // The first report says this page script has just started: no cover is on the page.
    const fresh = attending === null;
    attending = now;
    send({ type: 'attention', attending: now, ...(fresh ? { fresh } : {}) });
  }

  // How far you scroll, in screen-heights, summed over each minute with
  // attention and sent at its end, or sooner when attention goes or the page
  // changes in place (so it counts for the page it was on), with how long it
  // covers; nothing for a stretch without any. Only distance: never a
  // position, never what was on screen. Each scroller's last position is read
  // at most once a frame, from a passive listener.
  const SCROLL_REPORT_MS = 60_000;
  const JUMP_SCREENS = 3;
  let scrolled = 0;
  /** When the scroll now being summed began to count (attention, or the last report). */
  let counting = performance.now();
  /** @type {WeakMap<object, number>} */
  const lastTop = new WeakMap();
  /** @type {Set<Element | Document>} */
  const moved = new Set();
  let frame = 0;
  const topOf = (t) => (t === document ? window.scrollY : /** @type {Element} */ (t).scrollTop);
  // The page's own scroll is known from the start; an inner scroller's, from
  // its first scroll on (so that first scroll's distance is not counted).
  lastTop.set(document, window.scrollY);
  const measure = () => {
    frame = 0;
    for (const t of moved) {
      const top = topOf(t);
      const step = Math.abs(top - (lastTop.get(t) ?? top));
      // A jump of more than a few screens in one frame is the page's own (a
      // feed restoring where it was), not yours.
      if (step <= JUMP_SCREENS * window.innerHeight) scrolled += step;
      lastTop.set(t, top);
    }
    moved.clear();
  };
  document.addEventListener('scroll', (e) => {
    const t = /** @type {Element | Document} */ (e.target);
    // Without attention, only keep up with where it is: that distance isn't yours to count.
    if (!attending) return void lastTop.set(t, topOf(t));
    if (!lastTop.has(t)) lastTop.set(t, topOf(t));
    moved.add(t);
    frame ||= requestAnimationFrame(measure);
  }, { passive: true, capture: true, signal: listening.signal });
  /** Send what was scrolled since the last report, if anything. */
  function flushScroll() {
    if (frame) cancelAnimationFrame(frame);
    measure();
    const screens = scrolled / Math.max(1, window.innerHeight);
    const ms = performance.now() - counting;
    scrolled = 0;
    counting = performance.now();
    if (screens > 0) send({ type: 'scroll', screens, ms });
  }
  // In-page navigation (YouTube's and X's): what was scrolled belongs to the page being left.
  // (pushState changes the current entry without a navigate event; this hears both.)
  globalThis.navigation?.addEventListener('currententrychange', () => (attending ? flushScroll() : undefined), on);
  const scrollTimer = setInterval(() => (attending ? flushScroll() : undefined), SCROLL_REPORT_MS);
  listening.signal.addEventListener('abort', () => clearInterval(scrollTimer));

  document.addEventListener('visibilitychange', () => report(), on);
  window.addEventListener('focus', () => report(), on);
  window.addEventListener('blur', () => report(), on);
  // Kept in the back-forward cache, a page comes back without its script
  // starting again: it leaves with no cover, and comes back as fresh as a new one.
  window.addEventListener('pageshow', (e) => {
    if (/** @type {PageTransitionEvent} */ (e).persisted) attending = null;
    report();
  }, on);
  window.addEventListener('pagehide', (e) => {
    report(true);
    if (/** @type {PageTransitionEvent} */ (e).persisted) overlay.close();
  }, on);
  document.addEventListener(ARRIVED, () => live(), on);
  if (document.querySelector('mindfulness-overlay')) document.dispatchEvent(new Event(ARRIVED));
  report();

  // The shell counts a rung as shown only once it is drawn: say whether it
  // was, and if not, whether the page could have (it was busy) or not.
  runtime.onMessage.addListener((/** @type {Message} */ message, _sender, reply) => {
    if (!(message?.type === 'cue' && live())) return false;
    overlay.show(message.cue).then(
      (result) => reply({ shown: result === 'drawn', ready: result !== 'unready' }),
      () => reply({ shown: false, ready: false }),
    );
    return true;
  });
})();
