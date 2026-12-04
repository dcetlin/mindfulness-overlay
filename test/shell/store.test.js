// store.js against a stand-in chrome.storage: the accessors read back what
// they write, under the documented keys and areas, and tolerate junk.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** A minimal chrome.storage area. */
function area(name, listeners) {
  let data = {};
  return {
    data: () => data,
    reset() { data = {}; },
    async get(keys) {
      if (keys == null) return { ...data };
      const list = typeof keys === 'string' ? [keys] : keys;
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      for (const l of listeners) l(changes, name);
    },
    async remove(keys) {
      for (const k of typeof keys === 'string' ? [keys] : keys) delete data[k];
    },
  };
}
const listeners = [];
const local = area('local', listeners);
const session = area('session', listeners);
globalThis.chrome = { storage: { local, session, onChanged: { addListener: (l) => listeners.push(l) } } };

const store = await import('../../src/shell/store.js');
const { emptyState } = await import('../../src/core/state.js');
const { DEFAULT_SETTINGS } = await import('../../src/core/settings.js');

beforeEach(() => {
  local.reset();
  session.reset();
});

test('settings come back whole, and are saved normalized', async () => {
  assert.deepEqual((await store.loadSettings()).siteLimits, {});
  await store.saveSettings({ ...DEFAULT_SETTINGS, holdSeconds: 9999 });
  assert.equal(local.data().settings.holdSeconds, 120);
});

test("v1 settings settle once: their limits become youtube.com's own, and the old key goes", async () => {
  await local.set({ settings: { limits: { chain: 2, dwell: 20, returns: 5, hops: 4 }, holdSeconds: 5, sites: ['youtube.com', 'x.com', 'twitter.com'] } });
  await store.settleSettings();
  const saved = local.data().settings;
  assert.equal('limits' in saved, false, 'the old key is dropped');
  assert.deepEqual(saved.siteLimits, { 'youtube.com': { chain: 2 } });
  assert.deepEqual(saved.sites, ['youtube.com', 'x.com']);
  assert.equal(saved.holdSeconds, 5);
  await local.set({ settings: { ...saved, holdSeconds: 7 } });
  await store.settleSettings();
  assert.equal(local.data().settings.holdSeconds, 7, 'settings already settled are left alone');
});

test("Use defaults sticks even before v1 settings settle: the save that clears youtube.com's own drops the v1 key", async () => {
  await local.set({ settings: { limits: { chain: 2 }, sites: ['youtube.com', 'x.com'] } });
  const loaded = await store.loadSettings();
  assert.deepEqual(loaded.siteLimits, { 'youtube.com': { chain: 2 } });
  const { 'youtube.com': _, ...rest } = loaded.siteLimits;
  await store.saveSettings({ ...loaded, siteLimits: rest }); // what Use defaults does
  assert.equal('limits' in local.data().settings, false);
  assert.deepEqual((await store.loadSettings()).siteLimits, {}, 'youtube.com is back on what ships, for good');
});

test('core state splits across the two areas: tabs in session, the rest local', async () => {
  const state = { ...emptyState(), chosenUntil: 42, tabs: { 1: { site: 'x.com', kind: 'feed', key: 'k', since: null } } };
  await store.saveCoreState(state);
  assert.deepEqual(Object.keys(local.data()).sort(), ['chosenUntil', 'owed', 'rungs', 'signals']);
  assert.deepEqual(Object.keys(session.data()), ['tabs']);
  assert.deepEqual(await store.loadCoreState(), state);
  assert.equal(await store.loadChosenUntil(), 42);
});

test('rotation, words edits and the journal read back, empty by default', async () => {
  assert.deepEqual(await store.loadRotation(), {});
  await store.saveRotation({ whisper: 2 });
  assert.deepEqual(await store.loadRotation(), { whisper: 2 });

  assert.equal(await store.loadWordsEdits(), null);
  await store.saveWordsEdits('# whisper\nhi\n');
  assert.equal(await store.loadWordsEdits(), '# whisper\nhi\n');
  await store.forgetWordsEdits();
  assert.equal(await store.loadWordsEdits(), null);

  assert.deepEqual(await store.loadJournal(), []);
  await store.addJournalLine({ at: 1, line: 'one' });
  await store.addJournalLine({ at: 2, line: 'two' });
  assert.deepEqual((await store.loadJournal()).map((j) => j.line), ['one', 'two']);
  await store.clearJournal();
  assert.deepEqual(await store.loadJournal(), []);
});

test('history is saved in the same write as the core state, reads back whole, and clears', async () => {
  assert.deepEqual(await store.loadHistory(), {});
  const { tallyPractice } = await import('../../src/core/history.js');
  const h = tallyPractice({}, 'x.com', 'walk', new Date(2026, 10, 5, 12).getTime());
  const writes = [];
  listeners.push((changes, area) => writes.push([area, Object.keys(changes).sort().join()]));
  await store.saveCoreState(emptyState(), h);
  assert.deepEqual(writes[0], ['local', 'chosenUntil,history,owed,rungs,signals']);
  listeners.pop();
  assert.deepEqual(await store.loadHistory(), h);
  await store.clearHistory();
  assert.deepEqual(await store.loadHistory(), {});
});

test('junk in storage reads as empty', async () => {
  await local.set({ rotation: 'x', journal: 'x', words: 7, chosenUntil: 'soon' });
  assert.deepEqual(await store.loadRotation(), {});
  assert.deepEqual(await store.loadJournal(), []);
  assert.equal(await store.loadWordsEdits(), null);
  assert.equal(await store.loadChosenUntil(), 0);
});

test('changes from either area reach a listener by key', async () => {
  const heard = [];
  store.onStoreChange((changes) => heard.push(...Object.keys(changes)));
  await store.saveRotation({});
  await store.pageSalt();
  assert.deepEqual(heard, ['rotation', 'pageSalt']);
});

test('a carried session comes back with no tab showing a rung: every overlay left with the old copy', async () => {
  await session.set({ tabs: { 1: { site: 'x.com', kind: 'feed', key: 'k', since: null, up: { rung: 'pause', seen: false } } }, pageSalt: 's' });
  await store.carrySession();
  session.reset();
  await store.takeCarried();
  assert.equal(session.data().tabs[1].up, null);
  assert.equal(session.data().tabs[1].site, 'x.com');
  assert.equal(session.data().pageSalt, 's');
});

test('activity: one key a day, pruned past 30 days as a new day is first written, read back in order, cleared', async () => {
  const day = (iso) => new Date(`${iso}T12:00:00`).getTime();
  const e = (at) => ({ at, site: 'x.com', kind: 'scroll', screens: 1 });
  await local.set({ 'activity:2026-10-01': { events: [e(day('2026-10-01'))], dropped: 0 }, journal: [{ at: 1, line: 'mine' }] });
  await store.addActivity([e(day('2026-12-03')), e(day('2026-12-04')), e(day('2026-12-04') + 1)], day('2026-12-04'));
  const keys = Object.keys(local.data()).sort();
  assert.deepEqual(keys, ['activity:2026-12-03', 'activity:2026-12-04', 'journal'], 'the old day is gone; the journal is not touched');
  await store.addActivity([e(day('2026-12-04') + 2)], day('2026-12-04'));
  const activity = await store.loadActivity();
  assert.deepEqual(Object.keys(activity), ['2026-12-03', '2026-12-04']);
  assert.equal(activity['2026-12-04'].events.length, 3);
  assert.equal(store.activityChanged({ 'activity:2026-12-04': {} }), true);
  assert.equal(store.activityChanged({ history: {} }), false);
  await store.clearActivity();
  assert.deepEqual(Object.keys(local.data()), ['journal']);
});

test('activity: the 30th day back stays, the 31st goes', async () => {
  const day = (iso) => new Date(`${iso}T12:00:00`).getTime();
  const e = (at) => ({ at, site: 'x.com', kind: 'scroll', screens: 1, ms: 60_000 });
  await local.set({ 'activity:2026-11-04': { events: [e(day('2026-11-04'))], dropped: 0 }, 'activity:2026-11-05': { events: [e(day('2026-11-05'))], dropped: 0 } });
  await store.addActivity([e(day('2026-12-04'))], day('2026-12-04'));
  assert.deepEqual(Object.keys(local.data()).sort(), ['activity:2026-11-05', 'activity:2026-12-04']);
});

test('activity: nothing to add writes nothing', async () => {
  await store.addActivity([], Date.now());
  assert.deepEqual(local.data(), {});
});
