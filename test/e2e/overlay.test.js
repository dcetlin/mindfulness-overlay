// End to end: the unpacked extension in headless Chromium, against stand-in
// pages that navigate the way YouTube and X do. Each test gets a fresh
// browser profile. Run: npm run test:e2e

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFixtureServer, launch, waitForRung, rungOf, spaGo, takeFromVeil, hasDialog, overlayInside, lookAway, OVERLAY, EXTENSION_DIR } from './harness.js';

const LIMITS = { chain: 2, dwell: 20, returns: 20, hops: 2 };
/** The same limits of your own on both watched sites. */
const both = (limits) => ({ 'youtube.com': limits, 'x.com': limits });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @type {Awaited<ReturnType<typeof startFixtureServer>>} */
let server;
before(async () => {
  server = await startFixtureServer();
});
after(async () => {
  await server?.close();
});

/** Fresh browser with these settings, and a page open on a watched site. */
async function open(url, settings) {
  const browser = await launch(server.port);
  await browser.settings({ siteLimits: both(LIMITS), holdSeconds: 3, ...settings });
  for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
  const page = await browser.context.newPage();
  await page.goto(url);
  await sleep(500); // let the page script start and report
  return { browser, page };
}

test('the chain climbs whisper, veil and pause; the held breath passes; back on purpose goes quiet', async () => {
  const { browser, page } = await open('https://www.youtube.com/');
  try {
    assert.deepEqual((await browser.scriptsRegistered()).sort(), ['https://*.twitter.com/*', 'https://*.x.com/*', 'https://*.youtube.com/*']);
    // The overlay's own line after the hold comes from your words too.
    await browser.editWords('# choose\nA choice of my own.\n');

    await spaGo(page, '/watch?v=1');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'whisper');
    assert.equal(await page.evaluate((sel) => document.querySelector(sel).shadowRoot, OVERLAY), null, 'shadow root is closed');
    assert.equal((await overlayInside(page)).styled, true, 'overlay.css is read into the shadow root');
    assert.equal(await hasDialog(page), false, 'no idle dialog in the accessibility tree');

    await spaGo(page, '/watch?v=3');
    await waitForRung(page, 'veil', 'practices');
    assert.equal(await page.evaluate(() => document.body.inert), true, 'the page behind the veil is inert');
    assert.equal(await hasDialog(page), true, 'the open veil is a dialog to assistive tech');

    // "Keep watching" is disabled, and out of the focus loop, for four
    // seconds; then it is the fifth stop: the featured practice, the three
    // beside it, then Keep watching.
    await sleep(4300);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached' });
    assert.equal(await page.evaluate(() => document.body.inert), false, 'the page is back');
    await sleep(1000);
    assert.equal(await hasDialog(page), false, 'the closed veil leaves the accessibility tree');

    await spaGo(page, '/watch?v=4');
    await waitForRung(page, 'pause', 'hold');
    await sleep(400); // the ring takes focus

    // Let go early: the ring drains and the pause stays.
    await page.keyboard.down('Space');
    await sleep(1000);
    await page.keyboard.up('Space');
    await sleep(1200);
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'hold' });

    // Hold the whole breath: the pause passes to the choice.
    await page.keyboard.down('Space');
    await waitForRung(page, 'pause', 'choice');
    await page.keyboard.up('Space');
    assert.match((await overlayInside(page)).text, /^A choice of my own\. Step away Back, on purpose · 15 min$/);
    const passed = await browser.storage(['signals']);
    assert.equal(passed.signals['youtube.com'].chain, 0, 'a passed pause resets the signals');

    await sleep(400); // "Step away" takes focus
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter'); // Back, on purpose
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached' });
    const { chosenUntil } = await browser.storage(['chosenUntil']);
    assert.ok(chosenUntil > Date.now() + 14 * 60_000, 'a fifteen-minute chosen window is open');
    const popup = await browser.context.newPage();
    await popup.goto(`chrome-extension://${browser.id}/src/shell/popup/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#state')?.textContent);
    assert.match(await popup.textContent('#state'), /^On purpose\. Quiet for 1[45] more minutes\.$/, 'the popup reads the window');
    await popup.close();
    await page.bringToFront();

    // Inside the chosen window, more videos bring nothing.
    for (let v = 5; v < 10; v++) await spaGo(page, `/watch?v=${v}`);
    await sleep(1500);
    assert.equal((await rungOf(page)).rung, '');
    assert.equal((await browser.storage(['signals'])).signals['youtube.com'].chain, 0);
  } finally {
    await browser.close();
  }
});

test('Keep watching gets dearer in the same run; it never resets the signals; History mirrors it', async () => {
  const { browser, page } = await open('https://www.youtube.com/');
  const keepWatching = async () => {
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
  };
  try {
    for (let v = 1; v <= 3; v++) await spaGo(page, `/watch?v=${v}`);
    await waitForRung(page, 'veil', 'practices');
    assert.ok(['breath', 'posture', 'walk', 'journal'].includes(await page.evaluate((sel) => document.querySelector(sel).dataset.featured, OVERLAY)));
    assert.match((await overlayInside(page)).text, / 4s$/, 'the first wait is four seconds');
    await sleep(4300);
    await keepWatching();
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached' });
    for (let i = 0; i < 20 && !(await browser.storage(['signals'])).signals['youtube.com'].kept; i++) await sleep(100);
    const after = (await browser.storage(['signals'])).signals['youtube.com'];
    assert.equal(after.kept, 1);
    assert.equal(after.chain, 3, 'the signals are not reset');

    // Another veil in the same run: raise the limit and forget the rung, so two more videos bring one.
    await browser.options.evaluate(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, siteLimits: { ...settings.siteLimits, 'youtube.com': { ...settings.siteLimits['youtube.com'], chain: 3 } } }, rungs: {} });
    });
    await spaGo(page, '/watch?v=4');
    await spaGo(page, '/watch?v=5');
    await waitForRung(page, 'veil', 'practices');
    assert.match((await overlayInside(page)).text, / 8s$/, 'the second wait is eight');
    await sleep(4800);
    assert.match((await overlayInside(page)).text, / [1-4]s$/, 'past four seconds, still waiting');
    await sleep(4000);
    assert.match((await overlayInside(page)).text, /kept watching 1× this run$/);
    await keepWatching();
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached' });
    for (let i = 0; i < 20 && (await browser.storage(['signals'])).signals['youtube.com'].kept < 2; i++) await sleep(100);
    const { signals, history } = await browser.storage(['signals', 'history']);
    assert.equal(signals['youtube.com'].kept, 2);
    assert.equal(Object.values(history)[0].sites['youtube.com'].keptWatching, 2, 'today\'s tally mirrors it');
  } finally {
    await browser.close();
  }
});

test('afterwards, per practice: posture set to choose brings the choice, and the signals start over', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { afterwards: { posture: 'choose' } });
  try {
    for (let v = 1; v <= 3; v++) await spaGo(page, `/watch?v=${v}`);
    await waitForRung(page, 'veil', 'practices');
    await sleep(400);
    await takeFromVeil(page, 'posture');
    await waitForRung(page, 'veil', 'posture');
    await sleep(400);
    await page.keyboard.press('Enter'); // Done
    await waitForRung(page, 'veil', 'choice');
    assert.match((await overlayInside(page)).text, /Step away Back, on purpose · 15 min$/);
    const { signals } = await browser.storage(['signals']);
    assert.equal(signals['youtube.com'].chain, 0, 'every practice starts the signals over');
  } finally {
    await browser.close();
  }
});

test('a passed pause follows breath\'s afterwards: back thanks you and returns the page; the site hears nothing of the key held through', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { afterwards: { breath: 'back' }, siteLimits: { 'youtube.com': { chain: 1 } } });
  try {
    await page.evaluate(() => {
      window.siteHeard = [];
      document.addEventListener('keydown', (e) => window.siteHeard.push(e.key));
    });
    await spaGo(page, '/watch?v=1');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'pause', 'hold');
    await page.keyboard.down('KeyB');
    await waitForRung(page, 'pause', 'end');
    for (let i = 0; i < 5; i++) await page.keyboard.down('KeyB'); // repeats after the pass
    await page.keyboard.up('KeyB');
    assert.equal((await overlayInside(page)).text, 'Thank you so much. I love you so much');
    assert.deepEqual(await page.evaluate(() => window.siteHeard), [], 'the site heard none of the hold, nor its repeats after');
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached', timeout: 5000 });
    assert.equal(await page.evaluate(() => document.body.inert), false, 'the page is back');
  } finally {
    await browser.close();
  }
});

test('searches without settling veil on X, and a journal line is kept', async () => {
  const { browser, page } = await open('https://x.com/home');
  try {
    // Arriving with the page in front of you is one return, and starts the dwell clock.
    assert.equal((await browser.storage(['signals'])).signals['x.com'].returns.length, 1);
    assert.equal(await browser.dwellAlarm(), true);
    await spaGo(page, '/search?q=a');
    await spaGo(page, '/search?q=b');
    await waitForRung(page, 'whisper');
    await spaGo(page, '/search?q=c');
    await waitForRung(page, 'veil', 'practices');

    // While the cover is up the site hears no key but Tab (#9); typing still types.
    await page.evaluate(() => {
      window.siteHeard = [];
      for (const type of ['keydown', 'keypress', 'keyup']) document.addEventListener(type, (e) => window.siteHeard.push(e.key));
    });
    await sleep(400); // focus lands on the featured practice
    await page.keyboard.press('k');
    await page.keyboard.press('j');
    assert.equal((await rungOf(page)).card, 'practices', 'a letter takes nothing on the veil');
    await takeFromVeil(page, 'journal');
    await waitForRung(page, 'veil', 'journal');
    await sleep(400);
    await page.keyboard.type('Looking for rest, finding noise.');
    await page.keyboard.press('Tab');
    assert.equal(await browser.interceptObsidian(), true);
    await page.keyboard.press('Enter'); // Done
    await waitForRung(page, 'veil', 'end');
    assert.deepEqual(await browser.obsidianOpened(), [], 'Done opens nothing');
    assert.equal((await overlayInside(page)).text, 'Thank you so much. I love you so much', 'the thanks line, from the default words');
    assert.deepEqual((await page.evaluate(() => window.siteHeard)).filter((k) => k !== 'Tab'), [], 'the site heard no letter or Enter while the cover was up');

    for (let i = 0; i < 20; i++) {
      const { journal } = await browser.storage(['journal']);
      if (journal?.length) break;
      await sleep(100);
    }
    const { journal, signals } = await browser.storage(['journal', 'signals']);
    assert.equal(journal.length, 1);
    assert.equal(journal[0].line, 'Looking for rest, finding noise.');
    assert.equal(signals['x.com'].hops, 0, 'a practice taken resets the signals');
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached', timeout: 5000 });
  } finally {
    await browser.close();
  }
});

test('Open in Obsidian sends the line to today\'s daily note, takes one journal, then follows journal\'s afterwards', async () => {
  const { browser, page } = await open('https://x.com/home', { obsidianVault: 'Sample Vault', afterwards: { journal: 'choose' } });
  try {
    await spaGo(page, '/search?q=a');
    await spaGo(page, '/search?q=b');
    await spaGo(page, '/search?q=c');
    await waitForRung(page, 'veil', 'practices');
    await sleep(400);
    await takeFromVeil(page, 'journal');
    await waitForRung(page, 'veil', 'journal');
    await sleep(400);
    await page.keyboard.type('Back to the body & breath');
    await page.keyboard.press('Tab'); // Done
    await page.keyboard.press('Tab'); // Open in Obsidian
    // Never launch anything: the worker only records the address.
    assert.equal(await browser.interceptObsidian(), true, 'the stand-in is in place before the press');
    await page.keyboard.press('Enter');
    await waitForRung(page, 'veil', 'choice'); // journal's afterwards, here choose

    for (let i = 0; i < 20 && !(await browser.storage(['journal'])).journal?.length; i++) await sleep(100);
    const [tab] = await browser.options.evaluate(() => chrome.tabs.query({ url: 'https://x.com/*' }));
    assert.deepEqual(await browser.obsidianOpened(), [{
      tabId: tab.id,
      url: 'obsidian://daily?vault=Sample%20Vault&append=true&content=Back%20to%20the%20body%20%26%20breath',
    }], 'one address, on this tab');
    const { journal, history } = await browser.storage(['journal', 'history']);
    assert.deepEqual(journal.map((j) => j.line), ['Back to the body & breath'], 'the line is kept here too');
    assert.deepEqual(Object.values(history)[0].sites['x.com'].practices, { breath: 0, posture: 0, walk: 0, journal: 1 }, 'one journal');
    assert.equal(new URL(page.url()).pathname, '/search', 'the tab stays on its page');
  } finally {
    await browser.close();
  }
});

test('Open in Obsidian with no line and no vault opens the bare daily note, and afterwards close leaves the tab open', async () => {
  const { browser, page } = await open('https://x.com/home', { afterwards: { journal: 'close' } });
  try {
    await spaGo(page, '/search?q=a');
    await spaGo(page, '/search?q=b');
    await spaGo(page, '/search?q=c');
    await waitForRung(page, 'veil', 'practices');
    await sleep(400);
    await takeFromVeil(page, 'journal');
    await waitForRung(page, 'veil', 'journal');
    await sleep(400);
    await page.keyboard.type('   '); // only spaces: no line
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await browser.interceptObsidian(), true, 'the stand-in is in place before the press');
    await page.keyboard.press('Enter'); // Open in Obsidian
    await waitForRung(page, 'veil', 'end');
    assert.match((await overlayInside(page)).text, /the tab will wait, veiled/, 'close, after Obsidian, waits veiled');
    for (let i = 0; i < 20; i++) {
      const { history } = await browser.storage(['history']);
      if (history && Object.values(history)[0]?.sites['x.com']?.practices.journal) break;
      await sleep(100);
    }
    await sleep(500); // time enough for a close, were one coming
    assert.deepEqual((await browser.obsidianOpened()).map((o) => o.url), ['obsidian://daily']);
    assert.equal(page.isClosed(), false, 'the tab stays, so closing it cannot cancel the open');
    const { journal, history } = await browser.storage(['journal', 'history']);
    assert.equal(journal?.length ?? 0, 0, 'no line, nothing kept');
    assert.equal(Object.values(history)[0].sites['x.com'].practices.journal, 1);
  } finally {
    await browser.close();
  }
});

test('stepping away leaves the tab veiled, in your words, until you are back', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { siteLimits: both({ ...LIMITS, chain: 1 }) });
  try {
    await spaGo(page, '/watch?v=1');
    await waitForRung(page, 'whisper');
    await spaGo(page, '/watch?v=2'); // 2× the limit: the pause
    await waitForRung(page, 'pause', 'hold');
    await sleep(400); // the ring takes focus
    await page.keyboard.down('Space');
    await waitForRung(page, 'pause', 'choice');
    await page.keyboard.up('Space');
    await sleep(400); // "Step away" takes focus
    await page.keyboard.press('Enter');
    await waitForRung(page, 'pause', 'end');
    assert.equal((await overlayInside(page)).text, "Go well. the tab will wait, veiled I'm back");
    await sleep(4300); // "I'm back" waits before it can be pressed
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached', timeout: 5000 });
    assert.equal(await page.evaluate(() => document.body.inert), false, 'the page is back');
  } finally {
    await browser.close();
  }
});

test('any held key passes the breath, without the ring focused; only its own release lets go', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { siteLimits: both({ ...LIMITS, chain: 1 }) });
  try {
    // The site's own shortcuts listen on the document; they must hear none of the hold.
    await page.evaluate(() => {
      window.siteHeard = [];
      for (const type of ['keydown', 'keyup']) document.addEventListener(type, (e) => window.siteHeard.push(`${type} ${e.key}`));
    });
    const count = async () => Number((await overlayInside(page)).text.match(/(\d+) (?:hold any key|begin again)/)?.[1]);
    await spaGo(page, '/watch?v=1');
    await waitForRung(page, 'whisper');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'pause', 'hold');
    await sleep(400); // the ring takes focus
    await page.mouse.click(8, 8); // the dark cover, away from the ring
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'focus is off the ring');

    // A letter held, then let go early: the ring drains and the pause stays.
    // Its auto-repeat doesn't speed the hold (holdSeconds is 3).
    assert.equal(await count(), 3);
    await page.keyboard.down('KeyA');
    for (let i = 0; i < 12; i++) {
      await sleep(100);
      await page.keyboard.down('KeyA'); // repeat: true
    }
    assert.ok([1, 2].includes(await count()), 'over a second held, and not passed: the repeats neither end nor speed it');
    await page.keyboard.up('KeyA');
    await sleep(1200);
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'hold' });
    assert.equal(await count(), 3, 'a hold let go early drains');

    // A hold belongs to the key that started it. Releasing it ends the hold;
    // a second key's auto-repeat afterwards doesn't start one.
    await page.keyboard.down('KeyB');
    await page.keyboard.down('KeyX');
    await sleep(300);
    await page.keyboard.up('KeyB');
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      await page.keyboard.down('KeyX'); // repeat: true
    }
    await page.keyboard.up('KeyX');
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'hold' }, 'a repeat never starts a hold');

    // Tab still moves focus: from the page into the overlay.
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate((sel) => document.activeElement === document.querySelector(sel), OVERLAY), true, 'Tab moved focus');
    await page.mouse.click(8, 8);
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'focus is off the ring again');

    // Hold a letter through the breath, focus still off the ring; another key
    // pressed and released meanwhile doesn't end it.
    const began = Date.now();
    await page.keyboard.down('KeyH');
    await sleep(800);
    await page.keyboard.press('KeyJ');
    await waitForRung(page, 'pause', 'choice');
    assert.ok(Date.now() - began >= 2800, 'the hold took its full three seconds');
    await page.keyboard.up('KeyH');
    assert.deepEqual(await page.evaluate(() => window.siteHeard), ['keydown Tab', 'keyup Tab'], 'the site heard only the Tab');
    assert.equal((await browser.storage(['signals'])).signals['youtube.com'].chain, 0, 'a passed pause resets the signals');
  } finally {
    await browser.close();
  }
});

test('invitation only offers the choice beside the ring; stepping away can close the tab', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { topRung: 'invite', afterwards: { walk: 'close' }, siteLimits: both({ ...LIMITS, chain: 1 }) });
  try {
    await spaGo(page, '/watch?v=1');
    await waitForRung(page, 'whisper');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'pause', 'hold');
    await sleep(400); // the ring takes focus

    // Hold, then Tab to "Step away" with the key still down: focus moving
    // lets go, and neither the key's repeats nor its release there press the
    // button (which would close the tab).
    await page.keyboard.down('Space');
    await sleep(500);
    await page.keyboard.press('Tab');
    await sleep(4000);
    for (let i = 0; i < 5; i++) await page.keyboard.down('Space'); // repeat: true
    await page.keyboard.up('Space');
    await sleep(300);
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'hold' }, 'a hold away from the ring does not pass');

    // Step away, offered without a hold (focus is on it now).
    const closed = page.waitForEvent('close', { timeout: 5000 });
    await page.keyboard.press('Enter');
    await closed;
  } finally {
    await browser.close();
  }
});

test('each site climbs at its own limits; the markers on the meters say default or own, and reset', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { siteLimits: {} });
  const options = browser.options;
  const slider = (site, signal) => `#now [data-site="${site}"] [data-signal="${signal}"]`;
  try {
    // youtube.com whispers at the default chain of 4.
    for (let v = 1; v <= 3; v++) await spaGo(page, `/watch?v=${v}`);
    await sleep(800);
    assert.equal(await rungOf(page), null, 'three videos: nothing yet');
    await spaGo(page, '/watch?v=4');
    await waitForRung(page, 'whisper');

    // x.com ships a chain of 15: four posts bring nothing there.
    const x = await browser.context.newPage();
    await x.goto('https://x.com/home');
    await sleep(500);
    for (let p = 1; p <= 14; p++) await spaGo(x, `/someone/status/${p}`);
    await sleep(800);
    assert.equal(await rungOf(x), null, 'fourteen posts: nothing yet');
    await spaGo(x, '/someone/status/15');
    await waitForRung(x, 'whisper');

    // The panel shows each site's own four sliders, marked default.
    await options.bringToFront();
    await options.waitForSelector(slider('x.com', 'chain'));
    assert.deepEqual(await options.locator('#now .site').evaluateAll((els) => els.map((e) => e.dataset.site)), ['youtube.com', 'x.com']);
    assert.equal(await options.inputValue(`${slider('x.com', 'chain')} input`), '15');
    assert.equal(await options.textContent(`${slider('x.com', 'chain')} .from`), 'default');
    assert.equal(await options.textContent('#now [data-site="x.com"] [data-signal="chain"] .num'), '15 / 15', "Now reads x.com's own limit");
    assert.equal(await options.isDisabled('#now [data-site="x.com"] header button'), true, 'nothing of its own to reset');

    // Moving a slider makes that limit the site's own; Use defaults gives it back.
    await options.focus(`${slider('x.com', 'chain')} input`);
    await options.keyboard.press('ArrowRight');
    await options.waitForFunction((sel) => document.querySelector(sel)?.textContent === 'own', `${slider('x.com', 'chain')} .from`);
    assert.deepEqual((await browser.storage(['settings'])).settings.siteLimits, { 'x.com': { chain: 16 } });
    assert.equal(await options.textContent(`${slider('youtube.com', 'chain')} .from`), 'default', 'the other site is untouched');
    assert.equal(await options.evaluate((sel) => document.activeElement === document.querySelector(sel), `${slider('x.com', 'chain')} input`), true, 'the slider keeps focus through the redraw');
    // Quick presses each save, and each save redraws: the slider in hand keeps its own value.
    for (let i = 0; i < 4; i++) await options.keyboard.press('ArrowRight');
    await options.waitForFunction(() => chrome.storage.local.get('settings').then((r) => r.settings.siteLimits['x.com']?.chain === 20));
    await sleep(300);
    assert.equal(await options.inputValue(`${slider('x.com', 'chain')} input`), '20', 'quick presses land where they were aimed');
    assert.equal((await browser.storage(['settings'])).settings.siteLimits['x.com'].chain, 20);
    await options.click('#now [data-site="x.com"] header button');
    await options.waitForFunction((sel) => document.querySelector(sel)?.textContent === 'default', `${slider('x.com', 'chain')} .from`);
    assert.equal(await options.inputValue(`${slider('x.com', 'chain')} input`), '15');
    assert.deepEqual((await browser.storage(['settings'])).settings.siteLimits, {});

    // By pointer: a click off the marker moves nothing; dragging the marker moves it.
    const box = await options.locator(`${slider('x.com', 'dwell')} input`).boundingBox();
    const at = (v) => box.x + 8 + (v / 120) * (box.width - 16); // the thumb's centre for a value, on dwell's 0–120
    await options.mouse.click(at(90), box.y + box.height / 2);
    await sleep(300);
    assert.equal(await options.inputValue(`${slider('x.com', 'dwell')} input`), '15', 'a click on the meter is not a new limit');
    await options.mouse.move(at(15), box.y + box.height / 2);
    await options.mouse.down();
    await options.mouse.move(at(60), box.y + box.height / 2, { steps: 8 });
    await options.mouse.up();
    await options.waitForFunction(() => chrome.storage.local.get('settings').then((r) => (r.settings.siteLimits['x.com']?.dwell ?? 0) > 40));
  } finally {
    await browser.close();
  }
});

test('a twitter.com page counts toward x.com', async () => {
  const { browser, page } = await open('https://twitter.com/home', { siteLimits: { 'x.com': { chain: 2 } } });
  try {
    await spaGo(page, '/someone/status/1');
    await spaGo(page, '/someone/status/2');
    await waitForRung(page, 'whisper');
    const { signals } = await browser.storage(['signals']);
    assert.deepEqual(Object.keys(signals), ['x.com']);
    assert.equal(signals['x.com'].chain, 2);
  } finally {
    await browser.close();
  }
});

test('after Step away on an invitation-only pause, a held key passes no breath under the leave card', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { topRung: 'invite', siteLimits: { 'youtube.com': { chain: 1 } } });
  try {
    await spaGo(page, '/watch?v=1');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'pause', 'hold');
    await sleep(4400); // the choices beside the ring are ready
    await page.keyboard.press('Tab'); // from the ring to Step away
    await page.keyboard.press('Enter');
    await waitForRung(page, 'pause', 'end');
    await page.keyboard.down('KeyH');
    await sleep(4000); // longer than the three-second breath
    await page.keyboard.up('KeyH');
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'end' }, 'still leaving; no breath passed');
    const { history } = await browser.storage(['history']);
    assert.deepEqual(Object.values(history)[0].sites['youtube.com'].practices, { breath: 0, posture: 0, walk: 1, journal: 0 });
  } finally {
    await browser.close();
  }
});

test('a breath already filling when Step away is pressed stops there: no breath passes under the leave card (#19)', async () => {
  const { browser, page } = await open('https://www.youtube.com/', { topRung: 'invite', siteLimits: { 'youtube.com': { chain: 1 } } });
  try {
    await spaGo(page, '/watch?v=1');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'pause', 'hold');
    await sleep(4400); // the choices beside the ring are ready
    await page.keyboard.press('Tab'); // from the ring to Step away
    await page.keyboard.down('KeyH'); // a hold starts, focus on Step away
    await sleep(300);
    await page.keyboard.press('Enter'); // Step away, the ring still filling
    await waitForRung(page, 'pause', 'end');
    await sleep(4000); // longer than the three-second breath
    await page.keyboard.up('KeyH');
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'end' }, 'still leaving; no breath passed');
    const { history } = await browser.storage(['history']);
    assert.deepEqual(Object.values(history)[0].sites['youtube.com'].practices, { breath: 0, posture: 0, walk: 1, journal: 0 });
  } finally {
    await browser.close();
  }
});

test('nothing runs on a site that is not watched', async () => {
  const { browser, page } = await open('https://example.org/', { siteLimits: both({ ...LIMITS, chain: 1 }) });
  try {
    for (let v = 1; v < 6; v++) await spaGo(page, `/watch?v=${v}`);
    await sleep(1500);
    assert.equal(await rungOf(page), null, 'no overlay element was ever added');
    assert.equal(await browser.dwellAlarm(), false, 'no attention is being accounted');
    await browser.plantDwellAlarm();
    await page.close();
    await sleep(500);
    const stored = await browser.storage(null);
    assert.deepEqual(Object.keys(stored), ['settings'], 'closing an unwatched tab writes nothing');
    assert.equal(await browser.dwellAlarm(), false, 'but a stale dwell alarm is still cleared');
  } finally {
    await browser.close();
  }
});

test('the options page shows the signals live, and today\'s tally; history clears', async () => {
  const { browser, page } = await open('https://www.youtube.com/');
  const options = browser.options; // opened before anything happened; it must follow on its own
  const meter = (signal) => options.textContent(`#now [data-site="youtube.com"] [data-signal="${signal}"] .num`);
  const today = () => options.textContent('#history [data-site="youtube.com"] .day-line');
  const until = async (fn, want) => {
    for (let i = 0; i < 50; i++) {
      if (want.test(await fn())) return;
      await sleep(100);
    }
    assert.match(await fn(), want);
  };
  try {
    await until(() => meter('chain'), /^0 \/ 2$/);
    await spaGo(page, '/watch?v=1');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'whisper');
    await until(() => meter('chain'), /^2 \/ 2$/);
    assert.equal(await options.textContent('#now [data-site="youtube.com"] .rungs [aria-current]'), 'whisper');
    assert.match(await options.textContent('#now [data-site="youtube.com"] .run'), /^drift 1× \(chain\) · running since \d{1,2}:\d{2}(\s?[AP]M)?$/);
    assert.equal(await meter('dwell'), '0 / 20');

    await spaGo(page, '/watch?v=3');
    await waitForRung(page, 'veil', 'practices');
    await sleep(400); // focus lands on the featured practice
    await takeFromVeil(page, 'posture');
    await waitForRung(page, 'veil', 'posture');
    await sleep(400);
    await page.keyboard.press('Enter'); // Done
    await waitForRung(page, 'veil', 'end');

    await until(today, /posture 1/);
    assert.match(await today(), /^Today: \d+ min · whisper 1, veil 1 · posture 1 · kept watching 0 · 0 chosen windows · peaks: chain 3, dwell 0, returns 1, hops 0$/);
    await until(() => meter('chain'), /^0 \/ 2$/);
    assert.equal(await options.textContent('#now [data-site="youtube.com"] .rungs [aria-current]'), 'calm');
    assert.equal(await options.locator('#history [data-site="youtube.com"] .day').count(), 14);

    // One tab stop per strip; the arrow keys pick a day and the line follows.
    await options.focus('#history [data-site="youtube.com"] .bars');
    await options.keyboard.press('ArrowLeft');
    assert.match(await today(), /^\w{3}, .+: 0 min · no rungs/, 'yesterday, nothing then');
    await options.keyboard.press('End');
    assert.match(await today(), /^Today: /);

    options.once('dialog', (d) => d.accept());
    await options.click('#clear-history');
    await until(today, /^Today: 0 min · no rungs/);
    assert.equal((await browser.storage(['history'])).history, undefined);
  } finally {
    await browser.close();
  }
});

test('the settings page saves as you go: words on leaving their box, afterwards with a quiet "saved", sites by name', async () => {
  const browser = await launch(server.port);
  const o = browser.options;
  try {
    await o.reload();
    await o.waitForSelector('#groups [data-group="whisper"]');
    assert.equal(await o.locator('#groups .group').count(), 10, 'every group, with a preview');
    assert.match(await o.textContent('#groups [data-group="whisper"] .from'), /^default words$/);

    // Words: no Save button; leaving the box saves it.
    await o.click('#edit-words summary');
    await o.fill('#words', '# whisper\nA line of my own.\n');
    await o.focus('#new-site');
    await o.waitForFunction(() => document.querySelector('#groups [data-group="whisper"] .from')?.textContent === 'saved here');
    assert.equal(await o.textContent('#groups [data-group="whisper"] .preview'), 'A line of my own.');
    assert.equal(await o.isDisabled('#revert-words'), false);

    // Afterwards: a change saves, and says so quietly.
    await o.evaluate(() => {
      const line = document.querySelector('#saved');
      line.classList.remove('on');
      line.textContent = '';
    });
    await o.selectOption('select[name="afterwards.journal"]', 'close');
    await o.waitForFunction(() => chrome.storage.local.get('settings').then((r) => r.settings?.afterwards?.journal === 'close'));
    await o.waitForFunction(() => document.querySelector('#saved')?.classList.contains('on') && document.querySelector('#saved').textContent === 'saved');

    // Sites: stop watching one, then watch it again by its other name.
    await o.click('#sites [data-site="x.com"] button');
    await o.waitForFunction(() => document.querySelectorAll('#sites .site-line').length === 1);
    assert.equal(await o.evaluate(() => document.activeElement?.id), 'new-site', 'focus goes on to adding a site');
    assert.deepEqual((await browser.storage(['settings'])).settings.sites, ['youtube.com']);
    await o.fill('#new-site', 'https://twitter.com/home');
    await o.press('#new-site', 'Enter');
    await o.waitForFunction(() => document.querySelectorAll('#sites .site-line').length === 2);
    assert.deepEqual((await browser.storage(['settings'])).settings.sites, ['youtube.com', 'x.com'], 'twitter.com is x.com');
    assert.equal(await o.inputValue('#new-site'), '');
  } finally {
    await browser.close();
  }
});

test('if the overlay\'s look cannot load, it draws nothing rather than an unstyled cover', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mo-e2e-ext-'));
  for (const part of ['manifest.json', 'words.default.txt', 'src', 'icons']) cpSync(join(EXTENSION_DIR, part), join(dir, part), { recursive: true });
  rmSync(join(dir, 'src/overlay/overlay.css'));
  const browser = await launch(server.port, dir);
  try {
    await browser.settings({ siteLimits: both({ ...LIMITS, chain: 1 }), holdSeconds: 3 });
    for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
    const page = await browser.context.newPage();
    await page.goto('https://www.youtube.com/');
    await sleep(500);
    for (let v = 1; v < 4; v++) await spaGo(page, `/watch?v=${v}`);
    await sleep(1500);
    assert.ok((await browser.storage(['rungs'])).rungs['youtube.com'], 'a rung was due');
    assert.equal(await rungOf(page), null, 'but no overlay was drawn');
    assert.equal(await page.evaluate(() => document.body.inert), false, 'and the page stays usable');
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('words: a words.local.txt beside the manifest wins over placeholders; options edits win over both', async () => {
  // A copy of the extension, so the repo's own folder never holds a local words file.
  const dir = mkdtempSync(join(tmpdir(), 'mo-e2e-ext-'));
  for (const part of ['manifest.json', 'words.default.txt', 'src', 'icons']) cpSync(join(EXTENSION_DIR, part), join(dir, part), { recursive: true });
  const plain = await launch(server.port, dir);
  try {
    assert.equal((await plain.wordsFrom()).whisper, 'default', 'with no local file, the placeholders speak');
  } finally {
    await plain.close();
  }
  writeFileSync(join(dir, 'words.local.txt'), '# whisper\nA line of my own.\n');
  const browser = await launch(server.port, dir);
  try {
    let from = await browser.wordsFrom();
    assert.equal(from.whisper, 'local');
    assert.equal(from.veil, 'default', 'groups the local file lacks fall through');
    await browser.editWords('# whisper\nEdited on the options page.\n');
    from = await browser.wordsFrom();
    assert.equal(from.whisper, 'edits');
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('looking away and back counts no page: after in-page navigation, the page\'s report doesn\'t take it back to where it loaded', async () => {
  const { browser, page } = await open('https://www.youtube.com/watch?v=first', { siteLimits: both({ ...LIMITS, chain: 20 }) });
  try {
    await spaGo(page, '/watch?v=second');
    await sleep(300);
    const chain = async () => (await browser.storage(['signals'])).signals['youtube.com'].chain;
    assert.equal(await chain(), 2);
    for (let i = 0; i < 3; i++) {
      await lookAway(page, true);
      await sleep(200);
      await lookAway(page, false);
      await sleep(200);
    }
    assert.equal(await chain(), 2, 'three looks away and back, no new video');
  } finally {
    await browser.close();
  }
});

