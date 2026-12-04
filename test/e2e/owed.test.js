// End to end: a rung left unanswered follows you, one step higher, to every
// watched page; an answer or a rest clears it. And X climbs to its pause at
// its own limits, and one practice records once. Run: npm run test:e2e

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFixtureServer, launch, waitForRung, rungOf, spaGo, takeFromVeil, overlayInside, lookAway, OVERLAY } from './harness.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Synthetic limits: a veil at the third item in a row, a pause at the fourth. */
const LIMITS = { chain: 2, dwell: 20, returns: 20, hops: 5 };

/** @type {Awaited<ReturnType<typeof startFixtureServer>>} */
let server;
before(async () => {
  server = await startFixtureServer();
});
after(async () => {
  await server?.close();
});

async function fresh(settings = {}) {
  const browser = await launch(server.port);
  await browser.settings({ siteLimits: { 'youtube.com': LIMITS, 'x.com': LIMITS }, holdSeconds: 3, ...settings });
  for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
  return browser;
}

/** A page on a watched site, in front, with its page script reporting. */
async function visit(browser, url) {
  const page = await browser.context.newPage();
  await page.goto(url);
  await page.bringToFront();
  await sleep(500);
  return page;
}

/** Three posts in a row on x.com: the veil. */
async function veilOnX(browser) {
  const page = await visit(browser, 'https://x.com/home');
  for (let i = 1; i <= 3; i++) await spaGo(page, `/u/status/${i}`);
  await waitForRung(page, 'veil', 'practices');
  return page;
}

/** Wait for a stored value to satisfy `ok`. */
async function until(browser, keys, ok) {
  for (let i = 0; i < 50; i++) {
    const got = await browser.storage(keys);
    if (ok(got)) return got;
    await sleep(100);
  }
  return browser.storage(keys);
}

test('the dodge closes: a veil on x.com, then youtube.com in a new tab opens on the pause, and says why', async () => {
  const browser = await fresh();
  try {
    const xPage = await veilOnX(browser);
    const yt = await visit(browser, 'https://www.youtube.com/slow/feed'); // still loading when it arrives
    await waitForRung(yt, 'pause', 'hold');
    assert.match((await overlayInside(yt)).text, /the veil on x\.com, left unanswered/);
    assert.deepEqual(await rungOf(xPage), { rung: 'veil', card: 'practices' }, 'the tab you left is sent nothing out of sight; its veil waits');
    const { owed, signals } = await browser.storage(['owed', 'signals']);
    assert.equal(owed.rung, 'veil');
    assert.equal(owed.site, 'x.com');
    assert.equal(signals['youtube.com']?.chain ?? 0, 0, 'youtube.com\'s own drift is zero');
  } finally {
    await browser.close();
  }
});

test('a veil, its tab closed, the same site opened again: the pause; the held breath clears what was owed', async () => {
  const browser = await fresh();
  try {
    const first = await veilOnX(browser);
    await first.close();
    await until(browser, ['owed'], (s) => s.owed);
    const again = await visit(browser, 'https://x.com/home');
    await waitForRung(again, 'pause', 'hold');
    await sleep(400);
    await again.keyboard.down('Space');
    await waitForRung(again, 'pause', 'choice');
    await again.keyboard.up('Space');
    const { owed } = await until(browser, ['owed'], (s) => !s.owed);
    assert.equal(owed ?? null, null, 'a practice is an answer');

    // Nothing owed now: another watched page opens on nothing.
    const later = await visit(browser, 'https://www.youtube.com/');
    await sleep(1000);
    assert.equal((await rungOf(later))?.rung ?? '', '');
  } finally {
    await browser.close();
  }
});

/** Where the Done button is, read over CDP through the closed shadow root. */
async function doneAt(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    let backendNodeId = 0;
    const find = (n) => {
      if (n.localName === 'button' && (n.children ?? []).some((c) => c.nodeValue === 'Done')) backendNodeId = n.backendNodeId;
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) if (!backendNodeId) find(c);
    };
    find(root);
    assert.ok(backendNodeId, 'Done is on the card');
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId });
    const [x1, y1, , , x3, y3] = model.content;
    return { x: (x1 + x3) / 2, y: (y1 + y3) / 2 };
  } finally {
    await cdp.detach();
  }
}

/** The veil on x.com, posture taken from it, its Done in focus. */
async function postureCard(browser) {
  const page = await veilOnX(browser);
  await sleep(400);
  await takeFromVeil(page, 'posture');
  await waitForRung(page, 'veil', 'posture');
  await sleep(400);
  return page;
}

for (const [how, afterwards, press] of [
  ['clicked twice', 'back', async (page, at) => page.mouse.dblclick(at.x, at.y)],
  ['pressed, then clicked', 'veiled', async (page, at) => {
    await page.keyboard.press('Enter');
    await page.mouse.click(at.x, at.y);
  }],
]) {
  test(`one practice records once, its Done ${how}; and it answers the veil`, async () => {
    const browser = await fresh({ afterwards: { breath: 'choose', posture: afterwards, walk: 'veiled', journal: 'back' } });
    try {
      const page = await postureCard(browser);
      await press(page, await doneAt(page));
      await waitForRung(page, 'veil', 'end');
      await sleep(800);
      const { history, owed } = await browser.storage(['history', 'owed']);
      assert.equal(Object.values(history)[0].sites['x.com'].practices.posture, 1, 'one practice, one record');
      assert.equal(owed ?? null, null);
      // Answered: leaving the page now owes nothing.
      const yt = await visit(browser, 'https://www.youtube.com/');
      await sleep(1000);
      assert.equal((await rungOf(yt))?.rung ?? '', '');
    } finally {
      await browser.close();
    }
  });
}

test('a rest away from every watched site clears what was owed', async () => {
  const browser = await fresh();
  try {
    const first = await veilOnX(browser);
    await first.close();
    await until(browser, ['owed'], (s) => s.owed);
    // Ten minutes away, without waiting them: move every stored time back.
    await browser.options.evaluate(async () => {
      const back = 11 * 60_000;
      const { owed, signals } = await chrome.storage.local.get(['owed', 'signals']);
      for (const s of Object.values(signals)) {
        s.lastSeen -= back;
        s.runStart -= back;
        s.returns = s.returns.map((t) => t - back);
      }
      await chrome.storage.local.set({ owed: { ...owed, since: owed.since - back }, signals });
    });
    const later = await visit(browser, 'https://www.youtube.com/');
    await sleep(1000);
    assert.equal((await rungOf(later))?.rung ?? '', '', 'nothing owed after a rest');
    const { owed } = await browser.storage(['owed']);
    assert.equal(owed ?? null, null, 'the rested owed rung is dropped');
  } finally {
    await browser.close();
  }
});

test('coming back after a rest to the tab you left finds nothing owed', async () => {
  const browser = await fresh();
  try {
    const xPage = await veilOnX(browser);
    await lookAway(xPage, true);
    await until(browser, ['owed'], (s) => s.owed);
    assert.equal((await browser.storage(['owed'])).owed?.rung, 'veil', 'looking away leaves it');
    await browser.options.evaluate(async () => {
      const back = 11 * 60_000;
      const { owed, signals } = await chrome.storage.local.get(['owed', 'signals']);
      for (const s of Object.values(signals)) {
        s.lastSeen -= back;
        s.runStart -= back;
        s.returns = s.returns.map((t) => t - back);
      }
      await chrome.storage.local.set({ owed: { ...owed, since: owed.since - back }, signals });
    });
    await lookAway(xPage, false);
    await sleep(1500);
    assert.deepEqual(await rungOf(xPage), { rung: 'veil', card: 'practices' }, 'the veil it left is there, not stepped up');
    const { owed } = await browser.storage(['owed']);
    assert.equal(owed ?? null, null);
    // The veil is still up, and seen: leaving it again is owed again.
    await lookAway(xPage, true);
    const again = await until(browser, ['owed'], (s) => s.owed);
    assert.equal(again.owed?.rung, 'veil');
  } finally {
    await browser.close();
  }
});

test('reloading a page does not escape its pause', async () => {
  const browser = await fresh();
  try {
    await veilOnX(browser);
    const yt = await visit(browser, 'https://www.youtube.com/');
    await waitForRung(yt, 'pause', 'hold');
    await yt.reload();
    await waitForRung(yt, 'pause', 'hold');
    assert.equal((await browser.storage(['owed'])).owed?.rung, 'pause', 'the pause left by the reload is owed');
  } finally {
    await browser.close();
  }
});

test('X climbs to its pause at its own limits: chain 3 pauses at the sixth post, in a new tab still loading too', async () => {
  const browser = await fresh({ siteLimits: { 'x.com': { chain: 3, dwell: 10, hops: 3, returns: 3 } } });
  try {
    const page = await visit(browser, 'https://x.com/home');
    for (let i = 1; i <= 5; i++) await spaGo(page, `/u/status/${i}`);
    await waitForRung(page, 'veil', 'practices');
    await sleep(4300);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter'); // Keep watching: an answer
    await page.waitForSelector(`${OVERLAY}[data-rung=""]`, { state: 'attached' });
    await until(browser, ['owed', 'signals'], (s) => s.signals['x.com'].kept === 1);
    // A page slow to arrive: the pause is due before its page script can draw it.
    const post = await visit(browser, 'https://x.com/slow/u/status/6');
    await waitForRung(post, 'pause', 'hold');
    const { history, signals } = await browser.storage(['history', 'signals']);
    assert.equal(signals['x.com'].chain, 6);
    assert.equal(Object.values(history)[0].sites['x.com'].rungs.pause, 1);
  } finally {
    await browser.close();
  }
});
