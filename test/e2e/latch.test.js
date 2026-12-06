// End to end: the breath latch. A key's hold, clipped by Shift, fills with
// no key held, like the clip on a petrol pump; any fresh key or a press on
// the stage unclips it, and leaving lets it go. Run: npm run test:e2e

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFixtureServer, launch, waitForRung, rungOf, spaGo, overlayInside, lookAway } from './harness.js';

const LIMITS = { chain: 1, dwell: 20, returns: 20, hops: 2 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @type {Awaited<ReturnType<typeof startFixtureServer>>} */
let server;
before(async () => {
  server = await startFixtureServer();
});
after(async () => {
  await server?.close();
});

/**
 * A fresh browser on youtube.com, brought to its pause (a hold of `seconds`),
 * with focus off the ring and the site listening for keys on its document.
 */
async function atPause(seconds) {
  const browser = await launch(server.port);
  await browser.settings({ siteLimits: { 'youtube.com': LIMITS, 'x.com': LIMITS }, holdSeconds: seconds });
  for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
  const page = await browser.context.newPage();
  await page.goto('https://www.youtube.com/');
  await sleep(500);
  await page.evaluate(() => {
    window.siteHeard = [];
    for (const type of ['keydown', 'keyup']) document.addEventListener(type, (e) => window.siteHeard.push(`${type} ${e.key}`));
  });
  await spaGo(page, '/watch?v=1');
  await waitForRung(page, 'whisper');
  await spaGo(page, '/watch?v=2');
  await waitForRung(page, 'pause', 'hold');
  await sleep(400); // the ring takes focus
  await page.mouse.click(8, 8); // then focus goes back to the page, so no later press moves it
  return { browser, page };
}

/** The seconds left on the ring. @param {import('playwright').Page} page */
const count = async (page) => Number((await overlayInside(page)).text.match(/(\d+) (?:hold any key|begin again)/)?.[1]);

/**
 * Inside the closed shadow root, over CDP: whether the ring shows its
 * latched mark, what the live region last said, and where the ring is.
 * @param {import('playwright').Page} page
 */
async function ring(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const classOf = (n) => {
      const a = n.attributes ?? [];
      const i = a.indexOf('class');
      return i >= 0 ? a[i + 1].split(' ') : [];
    };
    /** @type {any} */ let ringNode = null;
    /** @type {any} */ let whisper = null;
    const walk = (n) => {
      if (classOf(n).includes('ring')) ringNode = n;
      if (classOf(n).includes('whisper')) whisper = n;
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c);
    };
    walk(root);
    const text = (n) => (n?.nodeType === 3 ? n.nodeValue : (n?.children ?? []).map(text).join(''));
    let box = null;
    if (ringNode) {
      const { model } = await cdp.send('DOM.getBoxModel', { nodeId: ringNode.nodeId });
      const [x1, y1, , , x3, y3] = model.border;
      box = { x: (x1 + x3) / 2, y: (y1 + y3) / 2 };
    }
    return { latched: ringNode ? classOf(ringNode).includes('latched') : false, said: text(whisper), center: box };
  } finally {
    await cdp.detach();
  }
}

/**
 * What the accessibility tree's live region holds, if it is in the tree under
 * the modal cover: a polite status, not ignored.
 * @param {import('playwright').Page} page
 */
async function liveRegionSays(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const status = nodes.find((n) => !n.ignored && n.role?.value === 'status' && n.properties?.some((p) => p.name === 'live' && p.value.value === 'polite'));
    return status ? (status.childIds ?? []).map((id) => byId.get(id)).filter((n) => n && !n.ignored).map((n) => n.name?.value).join(' ') : null;
  } finally {
    await cdp.detach();
  }
}

/** The answer events logged so far, today. @param {Awaited<ReturnType<typeof launch>>} browser */
async function answers(browser) {
  const all = await browser.options.evaluate(() => chrome.storage.local.get(null));
  return Object.entries(all).filter(([k]) => k.startsWith('activity:')).flatMap(([, d]) => d.events).filter((e) => e.kind === 'answer');
}

test('hands free: hold a letter, tap Shift, let go of both; the ring fills on and passes as a held breath does', async () => {
  const { browser, page } = await atPause(3);
  try {
    // Shift with nothing held does nothing.
    await page.keyboard.press('Shift');
    await sleep(600);
    assert.equal(await count(page), 3, 'Shift alone starts nothing');
    assert.equal((await ring(page)).latched, false, 'and clips nothing');

    // Shift's auto-repeat doesn't latch: Shift already down, a letter starts
    // the hold, Shift repeats, the letter is let go, the ring drains.
    await page.keyboard.down('Shift');
    await page.keyboard.down('KeyQ');
    for (let i = 0; i < 4; i++) {
      await sleep(80);
      await page.keyboard.down('Shift'); // repeat: true
    }
    assert.equal((await ring(page)).latched, false, 'a repeat of Shift clips nothing');
    await page.keyboard.up('KeyQ');
    await page.keyboard.up('Shift');
    await sleep(1000);
    assert.equal(await count(page), 3, 'and the hold let go drains');

    // The latch: a letter held, a fresh Shift, then both let go. Shift's own
    // repeats while latched don't unclip it.
    const began = Date.now();
    await page.keyboard.down('KeyA');
    await sleep(300);
    await page.keyboard.down('Shift');
    const latched = await ring(page);
    assert.equal(latched.latched, true, 'the ring shows its hands-free mark');
    assert.equal(latched.said, 'hands free', 'the live region says so');
    assert.equal(await liveRegionSays(page), 'hands free', 'in the accessibility tree, under the modal cover');
    for (let i = 0; i < 4; i++) {
      await sleep(80);
      await page.keyboard.down('Shift'); // repeat: true
    }
    await page.keyboard.up('KeyA');
    await page.keyboard.up('Shift');
    await sleep(800);
    assert.equal((await ring(page)).latched, true, 'still latched, no key held');
    assert.ok([1, 2].includes(await count(page)), 'filling with no key held');
    await waitForRung(page, 'pause', 'choice');
    assert.ok(Date.now() - began >= 2800, 'the latched hold took its full three seconds');
    await sleep(500);

    assert.deepEqual((await answers(browser)).map(({ rung, how, latched: l }) => ({ rung, how, latched: l })), [{ rung: 'pause', how: 'breath', latched: true }]);
    assert.equal((await browser.storage(['signals'])).signals['youtube.com'].chain, 0, 'it passes as a held breath does: the signals start over');
    assert.deepEqual(await page.evaluate(() => window.siteHeard), [], 'the site heard none of it');
  } finally {
    await browser.close();
  }
});

test('the latch ends: any key, a chord, a press on the stage, or leaving; what ends it starts no hold; a held breath logs no latch', async () => {
  const FULL = 6; // seconds: room for each step below on a slow runner, well short of passing
  const { browser, page } = await atPause(FULL);
  /** Let the ring drain, then say it is empty, unlatched and still the pause. */
  const drained = async (why) => {
    await sleep(1600);
    assert.equal(await count(page), FULL, `${why}: drained`);
    assert.equal((await ring(page)).latched, false, `${why}: unlatched`);
    assert.deepEqual(await rungOf(page), { rung: 'pause', card: 'hold' }, `${why}: not passed`);
  };
  /** Held a second and a half, a hold would read FULL - 1 or less. */
  const noHold = async (why) => {
    await sleep(1500);
    assert.equal(await count(page), FULL, `${why}: no hold of its own`);
  };
  const latch = async (key) => {
    await page.keyboard.down(key);
    await sleep(200);
    await page.keyboard.press('Shift');
    assert.equal((await ring(page)).latched, true, 'latched');
  };
  try {
    // Latched, then any key: the ring drains, and that key, held on, starts
    // no hold of its own.
    await latch('KeyA');
    await page.keyboard.up('KeyA');
    await page.keyboard.down('KeyB');
    assert.equal((await ring(page)).said, 'let go', 'the live region says it ended');
    await noHold('the key that ended it');
    await page.keyboard.up('KeyB');
    await drained('any key');

    // Latched with its key still down, then another key: the hold is that
    // key's again, an ordinary hold; its release lets it drain.
    await latch('KeyC');
    await page.keyboard.press('KeyD');
    assert.equal((await ring(page)).latched, false, 'unclipped');
    await sleep(1000);
    assert.ok((await count(page)) < FULL, 'still filling, on its own key');
    await page.keyboard.up('KeyC');
    await drained('its own key let go');

    // Latched, its key let go, then that same key pressed afresh: the press
    // ends the latch and starts no hold.
    await latch('KeyE');
    await page.keyboard.up('KeyE');
    await sleep(200);
    await page.keyboard.down('KeyE');
    await noHold('its own key again');
    await page.keyboard.up('KeyE');
    await drained('its own key again');

    // Escape unclips it too, and keeps its job (the browser's).
    await latch('KeyI');
    await page.keyboard.up('KeyI');
    await page.keyboard.press('Escape');
    await drained('Escape');

    // A chord while latched, its key still down: the hold ends.
    await latch('KeyK');
    await page.keyboard.down('Control');
    await page.keyboard.up('Control');
    await page.keyboard.up('KeyK');
    await drained('a chord');

    // Latched, then the window loses focus: it drains, as a held one does.
    await latch('KeyF');
    await page.keyboard.up('KeyF');
    await lookAway(page, true);
    await drained('the window blurred');
    await lookAway(page, false);

    // Latched, then a press on the ring: it lets go, and is no hold of its own.
    await latch('KeyG');
    await page.keyboard.up('KeyG');
    const { center } = await ring(page);
    assert.ok(center, 'the ring is on the page');
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await noHold('a press on the ring');
    await page.mouse.up();
    await drained('a press on the ring');

    // Latched with its key still down, then a press on the cover: it lets go
    // all the same, wherever the press lands.
    await latch('KeyL');
    await page.mouse.click(8, 8);
    await drained('a press on the cover, its key still down');
    await page.keyboard.up('KeyL');

    // A press-and-hold has no latch.
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await sleep(300);
    await page.keyboard.press('Shift');
    assert.equal((await ring(page)).latched, false, 'a pointer hold is not clipped');
    await page.mouse.up();
    await drained('a pointer hold let go');

    // A breath held all the way logs no latch.
    await page.keyboard.down('KeyH');
    await waitForRung(page, 'pause', 'choice');
    await page.keyboard.up('KeyH');
    await sleep(500);
    const logged = await answers(browser);
    assert.equal(logged.length, 1);
    assert.ok(!('latched' in logged[0]), 'no latched field on a held breath');
    assert.deepEqual(await page.evaluate(() => window.siteHeard), ['keydown Escape', 'keyup Escape', 'keydown Control', 'keyup Control'],
      'the site heard only the keys the cover always leaves it (#9): none of the hold\'s');
  } finally {
    await browser.close();
  }
});

test('a latched breath passes with its key still down; that key\'s release after is the hold\'s, not the page\'s', async () => {
  const { browser, page } = await atPause(3);
  try {
    await page.keyboard.down('KeyM');
    await sleep(200);
    await page.keyboard.press('Shift');
    await waitForRung(page, 'pause', 'choice');
    await sleep(300);
    await page.keyboard.up('KeyM');
    await sleep(500);
    assert.deepEqual((await answers(browser)).map((e) => e.latched), [true]);
    assert.deepEqual(await page.evaluate(() => window.siteHeard), [], 'the site heard neither the key nor its release');
  } finally {
    await browser.close();
  }
});
