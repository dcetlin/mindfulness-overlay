// The shell's page side: a content script on watched sites only.
//
// It tells the background whether this tab has attention (visible and
// focused), shows the cues the background sends, and hands back what the
// person chose. The messages are named in src/core/cue.js. It reads nothing from the page: no titles, text or keys.
// Video elements are only paused under a veil and resumed if you go back.

(() => {
  // Already running here, and still connected? Then this is a repeat injection.
  // (After the extension reloads, an old copy's runtime has no id, and a new
  // copy takes over.)
  if (globalThis.mindfulnessPage?.runtime?.id) return;
  globalThis.mindfulnessPage = { runtime: chrome.runtime };

  /** @type {HTMLMediaElement[]} */
  let paused = [];

  const overlay = globalThis.mindfulnessOverlay.create({
    onChoice(choice) {
      if (choice.type === 'keep-watching' || choice.type === 'chosen-window') resumeMedia();
      if (choice.type === 'practice' || choice.type === 'chosen-window') send(choice);
    },
    onVeil(open) {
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

  /** @param {object} message */
  function send(message) {
    try {
      chrome.runtime.sendMessage(message).catch(() => {});
    } catch {
      // The extension was reloaded or removed; this old script has no one to talk to.
    }
  }

  /** @type {boolean | null} */
  let attending = null;
  /** @param {boolean} [leaving]  the page is going away: attention ends */
  function report(leaving = false) {
    const now = !leaving && document.visibilityState === 'visible' && document.hasFocus();
    if (now === attending) return;
    attending = now;
    send({ type: 'attention', attending: now });
  }

  document.addEventListener('visibilitychange', () => report());
  window.addEventListener('focus', () => report());
  window.addEventListener('blur', () => report());
  window.addEventListener('pageshow', () => report());
  window.addEventListener('pagehide', () => report(true));
  report();

  chrome.runtime.onMessage.addListener((/** @type {import('../core/cue.js').Message} */ message) => {
    if (message?.type === 'cue') overlay.show(message.cue);
  });
})();
