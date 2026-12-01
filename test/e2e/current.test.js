// End to end: the extension keeps itself current with its folder (#12).
// A throwaway git copy of the extension is loaded unpacked; a commit to it
// stands in for a pull. Run: npm run test:e2e

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFixtureServer, launch, waitForRung, rungOf, spaGo, takeFromVeil, OVERLAY, EXTENSION_DIR } from './harness.js';

const LIMITS = { chain: 2, dwell: 20, returns: 20, hops: 2 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @type {Awaited<ReturnType<typeof startFixtureServer>>} */
let server;
before(async () => {
  server = await startFixtureServer();
});
after(async () => {
  await server?.close();
});

/** A copy of the extension in a git repository of its own, one commit in. */
function gitCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'mo-e2e-ext-'));
  for (const part of ['manifest.json', 'words.default.txt', 'src', 'icons']) cpSync(join(EXTENSION_DIR, part), join(dir, part), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=test', '-c', 'user.email=test@example.org', ...args], { encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-qm', 'one');
  return {
    dir,
    /** Change a file and commit it: what a pull does to the folder. */
    pull() {
      appendFileSync(join(dir, 'words.default.txt'), '\n');
      git('commit', '-qam', 'two');
    },
    head: () => git('rev-parse', 'HEAD').trim(),
  };
}

/** The live service worker, and the minute alarm sped up to a few seconds (unpacked alarms may run that fast). */
async function speedUp(context) {
  const [worker] = context.serviceWorkers();
  await worker.evaluate(() => chrome.alarms.create('current', { periodInMinutes: 0.05 }));
  return worker;
}

test('a pull into the folder reloads the extension within the alarm; nothing else does, nor a rebase part way', async () => {
  const copy = gitCopy();
  const browser = await launch(server.port, copy.dir);
  try {
    await browser.developerMode();
    const worker = await speedUp(browser.context);
    assert.equal(await browser.options.evaluate(() => chrome.storage.session.get('stamp').then((s) => s.stamp)), copy.head(), 'the stamp at load is the folder\'s commit');
    // An unchanged folder: the alarm fires and nothing reloads.
    let reloaded = false;
    worker.once('close', () => (reloaded = true));
    await sleep(7000);
    assert.equal(reloaded, false, 'no reload while the folder is as it was');
    // A rebase stopped part way: HEAD moves, but the folder isn't whole yet.
    mkdirSync(join(copy.dir, '.git/rebase-merge'));
    writeFileSync(join(copy.dir, '.git/rebase-merge/head-name'), 'refs/heads/main\n');
    copy.pull();
    await sleep(7000);
    assert.equal(reloaded, false, 'no reload while a rebase is part way');

    // The rebase finishes: now the moved stamp reloads it.
    const fresh = browser.context.waitForEvent('serviceworker', { timeout: 15_000 });
    const at = Date.now();
    rmSync(join(copy.dir, '.git/rebase-merge'), { recursive: true });
    const next = await fresh;
    assert.ok(Date.now() - at < 15_000);
    assert.equal(new URL(next.url()).host, browser.id, 'the same extension, reloaded');
    // The reloaded copy notes the new commit, and keeps its alarm.
    let noted = '';
    for (let i = 0; i < 50 && noted !== copy.head(); i++) {
      await sleep(100);
      noted = await next.evaluate(() => chrome.storage.session.get('stamp').then((s) => s.stamp)).catch(() => '');
    }
    assert.equal(noted, copy.head());
    assert.ok(await next.evaluate(() => chrome.alarms.get('current').then((a) => !!a)), 'the alarm runs on');
  } finally {
    await browser.close();
    rmSync(copy.dir, { recursive: true, force: true });
  }
});

test('after a reload, an open watched tab gets a working overlay, and the old one stands down', async () => {
  const copy = gitCopy();
  const browser = await launch(server.port, copy.dir);
  try {
    await browser.developerMode();
    await browser.settings({ siteLimits: { 'youtube.com': LIMITS, 'x.com': LIMITS }, holdSeconds: 3 });
    for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
    const page = await browser.context.newPage();
    await page.goto('https://www.youtube.com/');
    await sleep(500);
    // The old copy shows a whisper, so its overlay is on the page.
    await spaGo(page, '/watch?v=1');
    await spaGo(page, '/watch?v=2');
    await waitForRung(page, 'whisper');
    await page.evaluate((sel) => document.querySelector(sel).setAttribute('data-test', 'old'), OVERLAY);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const chain = async () => (await browser.context.serviceWorkers()[0].evaluate(() => chrome.storage.local.get('signals'))).signals['youtube.com'].chain;
    assert.equal(await chain(), 2);

    await speedUp(browser.context);
    const fresh = browser.context.waitForEvent('serviceworker', { timeout: 15_000 });
    copy.pull();
    await fresh;
    await sleep(1500); // let onInstalled re-register and inject
    assert.equal(await chain(), 2, 'the reload carried where each tab was: the open page is not counted again');

    const hosts = () => page.evaluate((sel) => document.querySelectorAll(sel).length, OVERLAY);
    assert.equal(await page.evaluate((sel) => document.querySelector(`${sel}[data-test="old"]`), OVERLAY), null, 'the old copy took its overlay off the page');
    // The page was never reloaded, yet the new copy hears and answers: the chain climbs on.
    await spaGo(page, '/watch?v=3');
    await waitForRung(page, 'veil', 'practices');
    assert.equal(await hosts(), 1, 'one overlay, the new copy\'s');
    await sleep(400);
    await takeFromVeil(page, 'posture');
    await waitForRung(page, 'veil', 'posture');
    await sleep(400);
    await page.keyboard.press('Enter'); // Done
    await waitForRung(page, 'veil', 'end');
    // An event the old copy hears now (its runtime gone) passes quietly.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sleep(300);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    rmSync(copy.dir, { recursive: true, force: true });
  }
});

test('a cue from an older shell (no afterwards, no featured) still lets Done end the card (#12)', async () => {
  const browser = await launch(server.port);
  try {
    await browser.settings({ siteLimits: { 'youtube.com': LIMITS, 'x.com': LIMITS }, holdSeconds: 3 });
    for (let i = 0; i < 50 && !(await browser.scriptsRegistered()).length; i++) await sleep(100);
    const page = await browser.context.newPage();
    // The page itself listens for the page script's word that it has arrived.
    await page.addInitScript(() => document.addEventListener('mindfulness-overlay-arrived', () => (window.heardArrived = true)));
    await page.goto('https://www.youtube.com/');
    await sleep(500);
    assert.equal(await page.evaluate(() => !!window.heardArrived), false, 'with no overlay on the page, the page script says nothing a page could hear');
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const [worker] = browser.context.serviceWorkers();
    // The shape a v1.2 worker sent: no afterwards, featured, kept, keepWaitSeconds or card hints.
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
      const offer = (practice, label, lines) => ({ practice, label, hint: '', lines });
      const cue = {
        rung: 'veil', phrase: 'An old veil.', signalLine: '3 videos in a row',
        offers: [offer('breath', 'Breath hold', ['b']), offer('posture', 'Posture', ['Sit tall.']), offer('walk', 'Walk', ['w']), offer('journal', 'Journal', ['j'])],
        moments: { choose: 'c', thanks: 'Thank you.', leave: 'l' },
        holdSeconds: 3, windowMinutes: 15, topRung: 'hold',
      };
      await chrome.tabs.sendMessage(tab.id, { type: 'cue', cue });
    });
    await waitForRung(page, 'veil', 'practices');
    await sleep(400);
    await takeFromVeil(page, 'posture');
    await waitForRung(page, 'veil', 'posture');
    await sleep(400);
    await page.keyboard.press('Enter'); // Done
    await waitForRung(page, 'veil', 'end');
    for (let i = 0; i < 40 && (await rungOf(page))?.rung; i++) await sleep(100);
    assert.deepEqual(await rungOf(page), { rung: '', card: '' }, 'the thanks card ends itself, as posture\'s shipped afterwards (back) says');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
