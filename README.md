# mindfulness-overlay

A calm browser overlay that notices when attention on YouTube or X has gone from chosen to pulled, and invites you back to your body (a breath hold, posture, a walk, a journal line) in your own words.

> Notice when attention has gone from chosen to pulled. Answer with the body, in your own words. Push back only as hard as the drift has earned.

Local-only: no network calls, no accounts. Nothing from the pages you visit is recorded, only counts, times, and the journal lines you choose to write. Chrome and Brave, Manifest V3, loaded unpacked. No build step.

| whisper | veil | pause | then choose |
|---|---|---|---|
| ![A whisper: one line fades in at the corner](docs/whisper.png) | ![The veil: the page dims behind a card of four practices](docs/veil.png) | ![The pause: press and hold the ring while you hold your breath](docs/pause.png) | ![After the hold: step away, or back on purpose](docs/choice.png) |

<sub>Placeholder words on a stand-in page, captured from the extension in headless Chromium.</sub>

## Load it unpacked

1. Clone this repo.
2. Open `chrome://extensions` (in Brave, `brave://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the repo folder (the one with `manifest.json`).
4. Pin the extension if you want its toolbar button. Its popup starts a chosen window and links to the settings.

After you edit a file, press the reload arrow on the extension's card. Tabs already open on a watched site pick it up without a reload.

## How it answers

It watches four broad rhythms on each watched site. Each **signal** has a **limit**:

| Signal | What it counts | Default limit |
|---|---|---|
| **chain** | videos (or single posts) opened, with no rest away from the site; feed pages don't break it | 4 |
| **dwell** | minutes with a feed page visible and focused | 20 |
| **returns** | arrivals on the site in the last hour (after 2+ minutes away) | 5 |
| **hops** | searches with no video or post opened between them | 4 |

**Drift** is the strongest signal over its limit. It climbs three **rungs**:

- **whisper** at 1×: a line fades in at the corner and out again. Costs nothing.
- **veil** at 1.5×: the page dims behind a card offering four **practices** (breath hold, posture, walk, journal). "Keep watching" appears after four seconds.
- **pause** at 2×: the page goes dark. Press and hold the ring while you hold your breath; letting go drains it. Then choose: step away, or go back on purpose for a **chosen window**, during which everything stays quiet.

Taking any practice, or passing a pause, starts every signal over. Ten minutes away from a site (a rest) starts its chain, dwell and hops over; returns roll off after an hour. A rung shows when drift first reaches it, then asks again every five minutes while drift stays there. Videos are paused under the veil and resume if you keep watching or go back on purpose.

Nothing locks. Each rung costs a little more to pass: nothing, a few seconds, one breath.

## Your words

The overlay speaks from seven groups: `whisper`, `veil`, `pause`, `breath`, `posture`, `walk`, `journal`. The format is plain text, one phrase per line under `# group` headings. Lines before the first heading are ignored. No line repeats twice running.

```text
# whisper
Still choosing this?
Shoulders.

# posture
Feet flat.
Crown up, chin back.
```

Words come from three places. Each group is taken from the first that has lines for it:

1. **The options page.** Edit and press *Save words*. Saving keeps every group as shown, so later changes to the files are hidden until you press *Forget my edits*.
2. **`words.local.txt`**, next to `manifest.json`. Copy `words.default.txt` to start. It is gitignored, so your words never get committed. Reload the extension after you change it.
3. **`words.default.txt`**, the placeholders that ship with the repo.

A local file can hold only the groups you have written so far; the rest fall through to the placeholders. The options page shows where each group is coming from.

## Settings

Open them from the toolbar popup, or from the extension's card (**Details → Extension options**).

- **Limits** for chain, dwell, returns and hops.
- **Breath hold**: seconds to press and hold at the pause (default 15).
- **Chosen window**: quiet minutes after "Back, on purpose" (default 15).
- **Top rung**: *held breath* (default; the choice comes after the hold) or *invitation only* (the choice is offered beside the ring after a moment).
- **Walk** (`walkTab`): *leave the tab veiled* (default) or *close the tab*. It applies to the Walk practice and to "Step away" after a pause.
- **Watched sites**: one per line, youtube.com, x.com and twitter.com by default. A new site asks for permission to run there; removing one gives the permission back.
- **Journal**: lines you write from the veil. *Export* saves them as a text file; *Clear* deletes them.

## What is and isn't recorded

Kept in `chrome.storage.local`, on this computer only:

- per watched site: the chain, dwell and hops counts, the times of arrivals in the last hour, and when you were last there
- the rung last shown per site and when; the end of any chosen window
- your settings, your words edits, which line each group used last, and your journal lines

Kept in `chrome.storage.session` (memory, gone when the browser closes): for each open watched tab, the site, the kind of page (watch, search or feed), whether it has your attention, and an eight-character hash used to tell one video from the next. The hash is salted with a random value made fresh each browser session, so a guessed video or search can't be checked against it.

Never recorded: page titles, page text, anything you type on a page, full addresses, video ids, search terms. The address of a page is reduced to *site + kind of page* in one function (`src/core/sighting.js`) and goes no further. There are no network requests, no remote code and no web fonts; text uses the system's fonts.

## Permissions, and why

| Permission | Why |
|---|---|
| `storage` | Signals, settings, words and journal lines, all local. |
| `alarms` | One alarm a minute, only while a watched tab is visible and focused, to count dwell. The service worker sleeps between events. |
| `scripting` | Registers the page script for exactly the watched sites, so no code runs anywhere else, and adds it to watched tabs already open at install. |
| Host access to `youtube.com`, `x.com`, `twitter.com` (https) | To show the overlay there and see those tabs change page, including in-page navigation. |
| Optional host access (`https://*/*`) | Asked per site, only when you add one to the watched list. |

There is no `tabs`, `history`, `webNavigation` or `<all_urls>` permission. Page changes, including YouTube's and X's in-page navigation, come from `tabs.onUpdated`, which reports the address only for sites the extension has host access to.

## How it's built

Plain ES modules with JSDoc types. The **core** is pure and browser-agnostic: it never calls `chrome.*` and runs under `node --test`. The **shell** adapts `chrome.*` to it. Two gates, both in the core. Inbound, `sighting.js` reduces a URL to a **sighting** (site + kind of page), and nothing past it sees the URL. Outbound, `cue.js` names what crosses to the page: a **cue** (the rung, its words, the signal line, the pause settings) and back, a **choice** (a practice taken, a chosen window). The overlay is DOM only, in a closed Shadow DOM, so the look is browser-agnostic too.

```mermaid
flowchart LR
  subgraph tab["watched tab (content script)"]
    page["shell/page.js<br/>attention, choices"]
    overlay["overlay/overlay.js<br/>whisper · veil · pause"]
  end
  subgraph shell["shell (chrome.*)"]
    bg["shell/background.js<br/>service worker"]
    store["shell/store.js"]
    sites["shell/sites.js"]
    wsrc["shell/words.js"]
  end
  subgraph core["core (pure, node --test)"]
    sighting["sighting.js<br/>URL to site + kind"]
    cue["cue.js<br/>cue, choice"]
    attention["attention.js"]
    signals["signals.js"]
    drift["drift.js"]
    words["words.js"]
    vocab["vocabulary.js"]
  end
  ui["options/ · popup/"]
  page -- "attention, choice" --> bg
  bg -- "cue" --> page
  page --> overlay
  bg --> sighting & attention & cue & words & vocab
  bg --> store & sites & wsrc
  store --> attention & vocab
  sites --> sighting
  attention --> signals & drift
  cue --> words & drift
  signals & drift & words --> vocab
  ui --> vocab & sighting & drift & words & wsrc
  ui -- "chosen window" --> bg
```

| Path | What it holds |
|---|---|
| `src/core/vocabulary.js` | The names (signals, rungs, practices), defaults and settings validation |
| `src/core/sighting.js` | The inbound gate: URL to site + kind of page |
| `src/core/cue.js` | The outbound gate: what a cue holds, the messages page and shell trade |
| `src/core/signals.js` | Signal accounting for one site: chain, dwell, returns, hops, rest |
| `src/core/drift.js` | Drift, rung selection, recurrence, the chosen window, signal lines |
| `src/core/attention.js` | Watched tabs and their attention, turned into signals per site; when a rung is due |
| `src/core/words.js` | Words parsing, precedence and no-repeat rotation |
| `src/overlay/overlay.js` | The look and its interactions, DOM only |
| `src/shell/background.js` | Service worker: listeners, the flow from event to cue |
| `src/shell/page.js` | Content script: reports attention, shows cues, returns choices |
| `src/shell/store.js`, `sites.js`, `words.js` | Storage, site registration, reading the words files |
| `src/options/`, `src/popup/` | Settings page and toolbar popup |

## Tests

```sh
npm install           # only for the end-to-end tests (Playwright)
npm test              # core: drift, rungs, decay and reset, chosen window, words
npx playwright install chromium
npm run test:e2e      # the unpacked extension in headless Chromium
```

The end-to-end tests run in a throwaway profile. Stand-in pages are served over local HTTPS on the watched sites' own hostnames, and every other hostname resolves to nowhere, so nothing reaches the network. They navigate the way YouTube and X do (`history.pushState`), and check that each rung appears, that a let-go breath drains and a full one passes, that a chosen window goes quiet, that a journal line is kept, that "close the tab" closes it, that an unwatched site gets nothing, and that words precedence holds with a real `words.local.txt`.

`tools/icons.mjs` redraws the icons.

## License

MIT
