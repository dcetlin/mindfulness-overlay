// Loads the unpacked extension in a throwaway headless Chromium profile and
// serves stand-in pages on the watched sites' real hostnames, over local
// HTTPS. Every hostname resolves either to the local fixture server or to
// nowhere, so nothing reaches the network and no real profile is touched.

import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const EXTENSION_DIR = fileURLToPath(new URL('../../', import.meta.url));
const FEED = readFileSync(new URL('./fixtures/feed.html', import.meta.url));

/** Hostnames the fixture server answers for: two watched sites (one under two names), one not. */
export const HOSTS = ['www.youtube.com', 'x.com', 'twitter.com', 'example.org'];

/**
 * A local HTTPS server that answers every path with the stand-in feed. A path
 * under /slow/ finishes a second late, so a tab's address is known well
 * before its page script runs.
 */
export async function startFixtureServer() {
  const dir = mkdtempSync(join(tmpdir(), 'mo-e2e-cert-'));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=fixture',
    '-keyout', key, '-out', cert,
  ], { stdio: 'ignore' });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (!req.url?.startsWith('/slow/')) return res.end(FEED);
    // The page commits at once (the tab has its address) but finishes loading,
    // and so runs its page script, only a second later.
    res.write(' '.repeat(1024));
    setTimeout(() => res.end(FEED), 1000);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    port,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * @param {number} port
 * @param {string} [extensionDir]  defaults to this repo
 */
export async function launch(port, extensionDir = EXTENSION_DIR) {
  const profile = mkdtempSync(join(tmpdir(), 'mo-e2e-profile-'));
  const rules = [...HOSTS.map((h) => `MAP ${h} 127.0.0.1:${port}`), 'MAP * ~NOTFOUND'].join(', ');
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', // the full browser in new headless mode, which can load extensions
    headless: true,
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      `--host-resolver-rules=${rules}`,
    ],
  });
  let [worker] = context.serviceWorkers();
  worker ??= await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/src/shell/options/options.html`);

  return {
    context,
    id,
    /** The options page, opened at launch and left open. */
    options,
    /** Read extension storage (local area) through the options page. */
    async storage(keys) {
      return options.evaluate((k) => chrome.storage.local.get(k), keys);
    },
    /** Write settings, then wait until the content script is registered for the sites. */
    async settings(settings) {
      await options.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
    },
    async scriptsRegistered() {
      return worker.evaluate(() => chrome.scripting.getRegisteredContentScripts().then((s) => s.flatMap((x) => x.matches)));
    },
    /** Which source each words group comes from, as the extension reads them. */
    async wordsFrom() {
      return options.evaluate(async () => {
        const { readWordsSources } = await import('/src/shell/words.js');
        const { mergeWords } = await import('/src/core/words.js');
        return mergeWords(await readWordsSources()).from;
      });
    },
    /** Save words as the options page would. */
    async editWords(text) {
      await options.evaluate((t) => chrome.storage.local.set({ words: t }), text);
    },
    /** Leave a dwell alarm behind, as a browser restart can. */
    async plantDwellAlarm() {
      await worker.evaluate(() => chrome.alarms.create('dwell', { periodInMinutes: 1 }));
    },
    /**
     * Stand in for Chrome handing an obsidian:// address to the app: the
     * worker's chrome.tabs.update records it and goes no further, so nothing
     * is ever launched. Any other address goes through as before. Returns
     * whether the stand-in is in place: the worker that would open it, now.
     */
    async interceptObsidian() {
      return worker.evaluate(() => {
        const g = /** @type {any} */ (globalThis);
        if (!g.obsidianOpened) {
          const real = chrome.tabs.update.bind(chrome.tabs);
          g.obsidianOpened = [];
          const standIn = (id, props) => (String(props?.url).startsWith('obsidian:')
            ? (g.obsidianOpened.push({ tabId: id, url: props.url }), Promise.resolve(undefined))
            : real(id, props));
          Object.defineProperty(chrome.tabs, 'update', { value: standIn, configurable: true, writable: true });
          g.obsidianStandIn = standIn;
        }
        return chrome.tabs.update === g.obsidianStandIn;
      });
    },
    /** The obsidian:// addresses the worker was asked to open, since interceptObsidian. */
    async obsidianOpened() {
      return worker.evaluate(() => /** @type {any} */ (globalThis).obsidianOpened ?? null);
    },
    /** Is the minute alarm that accounts dwell running? */
    async dwellAlarm() {
      return worker.evaluate(() => chrome.alarms.get('dwell').then((a) => !!a));
    },
    /**
     * Turn on developer mode, as Load unpacked needs. Without it a throwaway
     * profile lets the command-line extension load, but disables it when it
     * reloads itself.
     */
    async developerMode() {
      const page = await context.newPage();
      await page.goto('chrome://extensions');
      await page.evaluate(() => new Promise((done) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, done)));
      await page.close();
    },
    async close() {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

/** The overlay's host element, which carries data-rung and data-card. */
export const OVERLAY = 'mindfulness-overlay';

/**
 * Wait until the overlay shows a rung (and optionally a card).
 * @param {import('playwright').Page} page
 * @param {string} rung
 * @param {string} [card]
 */
export async function waitForRung(page, rung, card) {
  const sel = `${OVERLAY}[data-rung="${rung}"]` + (card ? `[data-card="${card}"]` : '');
  await page.waitForSelector(sel, { state: 'attached', timeout: 10_000 });
}

/** @param {import('playwright').Page} page */
export async function rungOf(page) {
  return page.evaluate((sel) => {
    const host = document.querySelector(sel);
    return host ? { rung: host.getAttribute('data-rung') ?? '', card: host.getAttribute('data-card') ?? '' } : null;
  }, OVERLAY);
}

const PRACTICES = ['breath', 'posture', 'walk', 'journal'];

/**
 * On the veil, with focus on the featured practice (where it lands), take a
 * practice by keyboard: the featured one, or one of the three beside it,
 * which follow in the practices' order.
 * @param {import('playwright').Page} page
 * @param {string} practice
 */
export async function takeFromVeil(page, practice) {
  const featured = await page.evaluate((sel) => document.querySelector(sel)?.getAttribute('data-featured'), OVERLAY);
  const others = PRACTICES.filter((p) => p !== featured);
  const tabs = practice === featured ? 0 : others.indexOf(practice) + 1;
  for (let i = 0; i < tabs; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
}

/** @param {import('playwright').Page} page @param {string} path */
export async function spaGo(page, path) {
  await page.evaluate((p) => window.spaGo(p), path);
}

/**
 * Whether the browser's accessibility tree holds a dialog right now. Read over
 * CDP, because the overlay's shadow root is closed to page scripts.
 * @param {import('playwright').Page} page
 */
export async function hasDialog(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    return nodes.some((n) => !n.ignored && n.role?.value === 'dialog');
  } finally {
    await cdp.detach();
  }
}

/**
 * What the overlay holds inside its closed shadow root, read over CDP (which
 * can pierce it): whether its stylesheet has loaded, and the cover's text.
 * @param {import('playwright').Page} page
 * @returns {Promise<{ styled: boolean, text: string }>}
 */
export async function overlayInside(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    /** @type {any} */
    let host = null;
    const find = (n) => {
      if (n.localName === 'mindfulness-overlay') host = n;
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) if (!host) find(c);
    };
    find(root);
    if (!host) return { styled: false, text: '' };
    const parts = { style: '', text: [] };
    const isCover = (n) => {
      const a = n.attributes ?? [];
      const i = a.indexOf('class');
      return i >= 0 && a[i + 1].split(' ').includes('cover');
    };
    const walk = (n, inStyle, inCover) => {
      if (n.nodeType === 3) {
        if (inStyle) parts.style += n.nodeValue;
        else if (inCover && n.nodeValue.trim()) parts.text.push(n.nodeValue.trim());
      }
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) {
        walk(c, inStyle || n.localName === 'style', inCover || isCover(n));
      }
    };
    walk(host, false, false);
    return { styled: parts.style.includes('.cover'), text: parts.text.join(' ') };
  } finally {
    await cdp.detach();
  }
}

/**
 * Let a page lose attention, or have it back, as looking at another window
 * would. Headless, every page keeps focus, so this tells the page script so in
 * its own world (the extension's isolated world, over CDP): `hasFocus` says
 * no, or yes again, and the window hears blur or focus.
 * @param {import('playwright').Page} page
 * @param {boolean} away
 */
export async function lookAway(page, away) {
  const cdp = await page.context().newCDPSession(page);
  try {
    /** @type {number[]} */
    const worlds = [];
    cdp.on('Runtime.executionContextCreated', ({ context }) => {
      if (context.auxData?.type === 'isolated' && context.origin.startsWith('chrome-extension://')) worlds.push(context.id);
    });
    await cdp.send('Runtime.enable');
    await new Promise((r) => setTimeout(r, 200));
    const expression = away
      ? `document.hasFocus = () => false; window.dispatchEvent(new Event('blur'));`
      : `delete document.hasFocus; window.dispatchEvent(new Event('focus'));`;
    for (const contextId of worlds) await cdp.send('Runtime.evaluate', { expression, contextId }).catch(() => {});
    if (!worlds.length) throw new Error('no isolated world on the page');
  } finally {
    await cdp.detach();
  }
}
