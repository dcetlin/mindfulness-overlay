// End to end: the activity log. Arrive, scroll, a rung, a dodge and an
// answer, then the export: the events in order, with settings and history,
// and never the journal. Run: npm run test:e2e

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startFixtureServer, launch, waitForRung, spaGo, lookAway } from './harness.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIMITS = { chain: 2, dwell: 20, returns: 20, hops: 5 };

/** Scroll counts only once the page has attention: wait until the worker has heard it has. */
async function untilAttending(browser) {
  for (let i = 0; i < 50; i++) {
    const { tabs } = await browser.options.evaluate(() => chrome.storage.session.get('tabs'));
    if (Object.values(tabs ?? {}).some((t) => t.since != null)) return;
    await sleep(100);
  }
}

/** @type {Awaited<ReturnType<typeof startFixtureServer>>} */
let server;
before(async () => {
  server = await startFixtureServer();
});
after(async () => {
  await server?.close();
});

test('the activity log follows a route, and exports it with settings and history, never the journal', async () => {
  const browser = await launch(server.port);
  try {
    await browser.settings({ siteLimits: { 'youtube.com': LIMITS, 'x.com': LIMITS }, holdSeconds: 3 });
    await browser.options.evaluate(() => chrome.storage.local.set({ journal: [{ at: Date.now(), line: 'a line only I should read' }] }));
    for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);

    // A feed on x.com, scrolled three screens, then a look away and back.
    const xPage = await browser.context.newPage();
    await xPage.goto('https://x.com/home');
    await xPage.bringToFront();
    await sleep(500);
    await xPage.evaluate(() => {
      document.body.append(Object.assign(document.createElement('div'), { style: 'height: 20000px' }));
    });
    await untilAttending(browser);
    for (let i = 0; i < 3; i++) {
      await xPage.evaluate(() => window.scrollBy(0, window.innerHeight));
      await sleep(100);
    }
    await lookAway(xPage, true);
    await sleep(300);
    await lookAway(xPage, false);
    await sleep(300);

    // Three posts: the veil. Then youtube.com in front: the veil is dodged, the pause comes, the breath answers it.
    for (let i = 1; i <= 3; i++) await spaGo(xPage, `/u/status/${i}`);
    await waitForRung(xPage, 'veil', 'practices');
    const yt = await browser.context.newPage();
    await yt.goto('https://www.youtube.com/');
    await yt.bringToFront();
    await waitForRung(yt, 'pause', 'hold');
    await sleep(400);
    await yt.keyboard.down('Space');
    await waitForRung(yt, 'pause', 'choice');
    await yt.keyboard.up('Space');
    await sleep(500);

    // Export, from the settings page.
    await browser.options.bringToFront();
    await browser.options.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.querySelector('#export-activity'))).disabled);
    const [download] = await Promise.all([browser.options.waitForEvent('download'), browser.options.click('#export-activity')]);
    assert.match(download.suggestedFilename(), /^activity-\d{4}-\d{2}-\d{2}\.json$/);
    const text = readFileSync(await download.path(), 'utf8');
    const file = JSON.parse(text);

    assert.ok(!/journal/i.test(Object.keys(file).join()), 'no journal in the file');
    assert.ok(!text.includes('a line only I should read'), 'no journal line anywhere in it');
    assert.equal(file.settings.holdSeconds, 3, 'the settings to read it by');
    assert.ok(Object.keys(file.history).length, 'and the daily history');
    const ats = file.events.map((e) => e.at);
    assert.deepEqual(ats, [...ats].sort((a, b) => a - b), 'in order');

    const find = (pred, what) => {
      const e = file.events.find(pred);
      assert.ok(e, what);
      return e;
    };
    const scroll = find((e) => e.kind === 'scroll', 'scroll on the feed');
    assert.equal(scroll.site, 'x.com');
    assert.ok(scroll.screens >= 2.5 && scroll.screens <= 3.5, `about three screens, got ${scroll.screens}`);
    assert.ok(scroll.ms >= 1000 && scroll.ms <= 60_000, 'and over how long');
    find((e) => e.kind === 'focus' && e.site === 'x.com' && e.ms > 0, 'a stretch of attention on x.com');
    find((e) => e.kind === 'arrive' && e.site === 'x.com' && e.page === 'item' && e.from === 'x.com', 'a post, straight from x.com');
    find((e) => e.kind === 'rung' && e.site === 'x.com' && e.rung === 'veil' && e.signal === 'chain' && e.value === 3 && !e.owed, 'the veil');
    find((e) => e.kind === 'answer' && e.site === 'x.com' && e.rung === 'veil' && e.how === 'dodged' && e.ms >= 0, 'the veil dodged');
    find((e) => e.kind === 'arrive' && e.site === 'youtube.com' && e.page === 'feed' && e.from === 'x.com', 'youtube.com, from x.com');
    find((e) => e.kind === 'rung' && e.site === 'youtube.com' && e.rung === 'pause' && e.owed, 'the owed pause');
    find((e) => e.kind === 'answer' && e.site === 'youtube.com' && e.rung === 'pause' && e.how === 'breath' && e.ms > 0, 'the breath answers it');

    for (const e of file.events) {
      for (const v of Object.values(e)) assert.ok(typeof v !== 'string' || !/[/?#=]/.test(v), `no address in ${JSON.stringify(e)}`);
    }

    // Clear activity, through the worker.
    browser.options.once('dialog', (d) => d.accept());
    await browser.options.click('#clear-activity');
    await browser.options.waitForFunction(() => document.querySelector('#activity-status')?.textContent === 'nothing kept');
    const left = await browser.storage(null);
    assert.deepEqual(Object.keys(left).filter((k) => k.startsWith('activity:')), []);
    assert.ok(left.journal, 'clearing activity leaves the journal');
  } finally {
    await browser.close();
  }
});

test('scrolling a feed, then into a post in the same tab: the scroll counts for the feed it was on', async () => {
  const browser = await launch(server.port);
  try {
    await browser.settings({ siteLimits: { 'x.com': { chain: 20, dwell: 120, returns: 20, hops: 20 } } });
    for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
    const page = await browser.context.newPage();
    await page.goto('https://x.com/home');
    await page.bringToFront();
    await sleep(500);
    await page.evaluate(() => document.body.append(Object.assign(document.createElement('div'), { style: 'height: 20000px' })));
    await untilAttending(browser);
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => window.scrollBy(0, window.innerHeight));
      await sleep(100);
    }
    await spaGo(page, '/u/status/1'); // no look away: the page change sends it
    let scroll;
    for (let i = 0; i < 30 && !scroll; i++) {
      await sleep(100);
      const all = await browser.storage(null);
      scroll = Object.entries(all).filter(([k]) => k.startsWith('activity:')).flatMap(([, d]) => d.events).find((e) => e.kind === 'scroll');
    }
    assert.ok(scroll, 'the feed\'s scroll was kept');
    assert.ok(scroll.screens >= 1.5 && scroll.screens <= 2.5, `about two screens, got ${scroll.screens}`);
  } finally {
    await browser.close();
  }
});
