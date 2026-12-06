# mindfulness-overlay

A calm browser overlay that notices when attention on YouTube or X has gone from chosen to pulled, and invites you back to your body (a breath hold, posture, a walk, a journal line) in your own words.

> Notice when attention has gone from chosen to pulled. Answer with the body, in your own words. Push back only as hard as the drift has earned.

Local-only: no network calls, no accounts. Nothing from the pages you visit is recorded, only counts, times, and the journal lines you choose to write. Chrome and Brave, Manifest V3, loaded unpacked. No build step.

| whisper | veil | pause | then choose |
|---|---|---|---|
| ![A whisper: one line fades in at the corner](docs/whisper.png) | ![The veil: the page dims behind one featured practice, with its words, and three more as icons](docs/veil.png) | ![The pause: hold any key, or press and hold the ring, while you hold your breath](docs/pause.png) | ![After the hold: step away, or back on purpose](docs/choice.png) |

<sub>Placeholder words on a stand-in page, captured from the extension in headless Chromium.</sub>

## Load it unpacked

1. Clone this repo.
2. Open `chrome://extensions` (in Brave, `brave://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the repo folder (the one with `manifest.json`).
4. Pin the extension if you want its toolbar button. Its popup starts a chosen window and links to the settings.

Pull, and it reloads itself within a minute. Tabs already open on a watched site get the fresh overlay without a reload of their own.

It knows to reload because it reads which commit the folder is checked out at (`.git/HEAD`) once a minute, and only when loaded unpacked. That needs a git checkout: a folder without `.git` (a downloaded zip, say) never reloads itself, and an edit you haven't committed doesn't move the commit, so after one, press the reload arrow on the extension's card.

## How it answers

It watches four broad rhythms on each watched site. Each **signal** has a **limit**, and each site has its own limits:

| Signal | What it counts | youtube.com, and any other site | x.com |
|---|---|---|---|
| **chain** | videos (or single posts) opened, with no rest away from the site; feed pages don't break it | 4 | 15 |
| **dwell** | minutes with a feed page visible and focused | 20 | 15 |
| **returns** | arrivals on the site in the last hour (after 2+ minutes away) | 5 | 6 |
| **hops** | searches with no video or post opened between them | 4 | 4 |

These are the defaults. A post takes seconds where a video takes minutes, so X's chain sits higher; its feed is where it pulls, so its dwell sits lower. x.com and twitter.com are one site: a page on twitter.com counts toward x.com.

**Drift** is the strongest signal over its limit. It climbs three **rungs**:

- **whisper** at 1×: a line fades in at the corner and out again. Costs nothing.
- **veil** at 1.5×: the page dims behind a card offering four **practices** (breath hold, posture, walk, journal). One is featured, with its icon, its words and what to do; it rotates, never the same twice running. The other three sit beside it as icons, one tap each. "Keep watching" is always offered, after a wait that grows in the same run: 4 seconds, then 8, then 12. A rest, a practice or a chosen window brings it back to 4. Keeping watching never resets the signals.
- **pause** at 2×: the page goes dark. Hold any key, or press and hold the ring, while you hold your breath; letting go drains it. The hold belongs to the key that began it, so pressing and releasing another key along the way doesn't end it. To go hands free, tap Shift while a key holds: the ring fills on with nothing held, like the clip on a petrol pump, until any key or a press on the screen lets it go. If your key is still down when another key ends it, the hold is your key's again. Leaving the window lets it go too. Tab and Escape keep their usual jobs; Tab moving focus off the ring lets it drain. Then, by default, choose: step away, or go back on purpose for a **chosen window**, during which everything stays quiet.

What follows a practice is that practice's **afterwards**: *back* (a thank-you, then the page), *choose* (step away, or back on purpose), *veiled* (the page waits under the cover until "I'm back") or *close* (the tab closes). By default, breath → choose, posture → back, walk → veiled, journal → back. Every practice starts the signals over, whatever comes after. Step away, after a pause, is leaving: it closes the tab when Walk's afterwards is *close*, and otherwise waits veiled.

The journal card has **Open in Obsidian** beside Done. It takes the journal practice just as Done does, keeps your line here as Done does, and opens today's daily note in Obsidian with your line added at the end (with no line, it just opens the note). Then comes journal's afterwards, except that *close* leaves the tab open, waiting veiled until you're back, so closing it can't cancel the open. It uses core Obsidian's own `obsidian://daily` address, which needs the Daily notes core plugin turned on, and no community plugin. The first time, Chrome asks "Open Obsidian?". Tick *Always allow* so it opens in one tap from then on.

While the cover is up, the page underneath hears no key but Tab, Escape and chords with Ctrl, Alt or Cmd (on its document, where YouTube and X listen), so a letter can't start a video behind it. Typing a journal line and pressing the overlay's buttons work as usual.

Time is counted once a minute while a watched tab is in front of you; a longer gap (the computer slept) counts as three minutes at most, for dwell and for the daily tally alike, and the rest of it is time away: sleep as long as a rest is a rest. Taking any practice, or passing a pause, starts every signal over. Ten minutes away from a site (a rest) starts its chain, dwell and hops over; returns roll off after an hour. A rung shows when drift first reaches it, then asks again every five minutes while drift stays there. Videos are paused under the veil and resume if you keep watching or go back on purpose.

A veil or pause you saw and left without an answer is **owed**. Leaving means closing its tab, going to another page in it (a reload too), or looking at another tab or window. A glance away and back to the same tab within ten seconds (the address bar, a notification) leaves nothing. A page changing in a tab you aren't looking at (YouTube playing on in the background, say) doesn't count until you look at it. While a rung is owed, every watched page in front of you, on any watched site and on the same one, opens on it one step higher: a veil left comes back as the pause, and a pause left stays the pause. That site's own drift doesn't matter. Its quiet line says why, for example "the veil on x.com, left unanswered". With the top rung set to invitation only, it is still an invitation. An answer on any tab clears it: a practice, back on purpose, or Keep watching (which keeps its growing wait). So does a rest, ten minutes away from every watched site. A rung shown in a tab you never looked at was never in front of you, so leaving it owes nothing.

The whole owed rule, as one diagram, is in [docs/design.md](docs/design.md#how-it-works-in-ten-seconds).

Nothing locks. Each rung costs a little more to pass: nothing, a few seconds, one breath.

## Your words

The overlay speaks from ten groups:

- the rungs: `whisper`, `veil`, `pause`
- the practices: `breath`, `posture`, `walk`, `journal`
- the overlay's own moments: `choose` (after the held breath), `thanks` (after a practice) and `leave` (walking, or stepping away)

The format is plain text, one phrase per line under `# group` headings. Lines before the first heading are ignored. No line repeats twice running.

The practices' labels, icons and one-line actions on the veil ("Breath hold · press, then hold any key") are fixed text, not words. So is the note under `leave` when the tab stays veiled.

```text
# whisper
Still choosing this?
Shoulders.

# posture
Feet flat.
Crown up, chin back.
```

Words come from three places. Each group is taken from the first that has lines for it:

1. **The settings page.** Open *Edit your words*; they save when you leave the box. Saving keeps every group as shown, so later changes to the files are hidden until you press *Forget my edits*.
2. **`words.local.txt`**, next to `manifest.json`. Copy `words.default.txt` to start. It is gitignored, so your words never get committed. Reload the extension after you change it.
3. **`words.default.txt`**, the default words that ship with the repo. They are written in one voice, with `{YOUR NAME}` where a name goes.

A local file can hold only the groups you have written so far; the rest fall through to the defaults. The options page shows where each group is coming from.

## Settings

Open them from the toolbar popup, or from the extension's card (**Details → Extension options**). The page is one column, ordered by the questions you bring to it. Every change saves as you make it, with a quiet "saved" at the corner; your words save when you leave their box.

1. **How am I doing?** Each watched site as the extension sees it now. Each signal is a meter, and the marker on it is that signal's limit: drag it, or focus it and use the arrow keys. Ticks past the marker show where the veil (half again past it) and the pause (double) would come. Each limit says whether it is the site's *default* or its *own*, and *Use defaults* gives the site its defaults back. Beside the site's name, the rung its drift would bring; under the meters, the drift and when the current run began (a run is your time on a site since you were last away 10 minutes or more). It redraws whenever the numbers are saved, and at the moment a window ends, a rest arrives or a return rolls off the hour; it never polls. Then **the last 14 days**: one quiet bar per day per site for minutes spent there, with a dot for the highest rung shown (larger for a higher rung). Hover a day, or focus a strip and use the arrow keys, for that day's whole tally.

   A site's defaults are what ships: 4, 20, 5 and 4 for any site, with x.com's own chain, dwell and returns over them. *Use defaults* always restores what ships. Limits saved before sites had their own become youtube.com's own (and any other watched site's), where they differ from what ships; x.com keeps what ships for it. A site taken off the watched list keeps its own limits, for if it comes back.
2. **What does it say?** Your words, each group with a preview of its lines and where it comes from: saved here, `words.local.txt`, or the default words. *Edit your words* opens the whole text; *Forget my edits* follows the files again.
3. **What happens when?** The rungs in the order you meet them. The whisper. The veil, with each practice's **afterwards** (*back*, *choose*, *veiled* or *close*, as above; a *close the tab* saved for Walk before this setting existed carries over). The pause, with the **breath hold** in seconds (default 15) and the **top rung**: *held breath* (default) or *invitation only* (the choice is offered beside the ring after a moment). Beside them, the **Obsidian vault** that Open in Obsidian opens, by name. Leave it empty (the default) for the vault Obsidian last had open. Then Back, on purpose, with the **chosen window** in minutes (default 15).
4. **Where does it watch?** The watched sites, youtube.com and x.com by default. Watching x.com watches twitter.com too, under the same limits and counts. *Watch* a new site by name, which asks for permission to run there; *Stop watching* gives it back.
5. **What does it keep?** The journal (lines you write from the veil: *Export* saves them as a text file, *Clear* deletes them), the history (*Clear*), and what is and isn't recorded.

| How am I doing | The last 14 days |
|---|---|
| ![Per site, four meters with the limit as a marker on each, default or own, and Use defaults](docs/now.png) | ![The history strip: per site, one bar per day for minutes on the site, a dot for the highest rung](docs/history.png) |

The whole page, [light](docs/settings/820-light.png) and [dark](docs/settings/820-dark.png), and at phone width, [light](docs/settings/375-light.png) and [dark](docs/settings/375-dark.png).

<sub>Sample data in a throwaway browser profile.</sub>

## What is and isn't recorded

Kept in `chrome.storage.local`, on this computer only:

- per watched site: the chain, dwell and hops counts, the times of arrivals in the last hour, and when you were last there
- per watched site: when its current run began (the first attention after a rest), for "since the last rest", and how many times you kept watching in it
- the rung last shown per site and when; the end of any chosen window
- a rung owed, if any: which rung was left unanswered (veil or pause), on which watched site, and when
- per watched site per day, for 30 days: minutes on the site, the peak of each signal, how many times each rung showed, how many of each practice you took, how many times you kept watching, and how many chosen windows you started (plus chosen windows started from the toolbar, per day). Only these counts. Older days are dropped as new ones are written.
- activity, per day for 30 days, in order: each time a watched page comes in front of you (the site, the kind of page, the watched site your attention was last on, and how long since it left there); each rung shown (the signal and its value that brought it, or that it was owed); each veil or pause answered or left (how: the practice, Keep watching, back on purpose, or left without an answer, and how long after it was shown, and whether a breath passed hands free; looking away and back within ten seconds is not leaving); each rest away from every watched site (from when you left, logged as you come back); how long each stretch of attention on a site lasted; and on feed pages, how many screen-heights you scrolled with the page in front of you, each minute (or less, when you looked away or moved to another page), and over how long. Times, sites, kinds and counts only. At most 2,000 events a day (a heavy day is about 1,200, near 120 KB); past that, only how many more there were. Older days are dropped as new ones are written. On the settings page, Activity's **Export** downloads it as one JSON file, with your settings and the daily history, never the journal; its **Clear** deletes it. Diagrams of where it flows, what each event holds, and an example route are in [docs/design.md](docs/design.md#the-activity-log)
- your settings (the Obsidian vault's name among them, if you set one), your words edits, which line each group used last (and which practice was featured last), and your journal lines
- for the second or two it takes to reload itself (loaded unpacked, after a pull), what `chrome.storage.session` holds (below), salt and hashes included, so the reload doesn't lose track of open tabs and count their pages again; the next copy takes it back and deletes it, and anything older than a minute is dropped unread

Kept in `chrome.storage.session` (memory, gone when the browser closes): the commit the extension's folder was at when it loaded; and for each open watched tab, the site, the kind of page (an item such as a video or a post, a search, or a feed), whether it has your attention and since when (and since when this stretch of it), the veil or pause it shows that you haven't answered yet (when it was shown, whether it has been in front of you, and when you last looked away from it), the kind of page it was on before this one (a scroll report arriving within a second and a half of a page change is about that page), and an eight-character hash used to tell one video from the next. The hash is salted with a random value made fresh each browser session, so a guessed video or search can't be checked against it.

Open in Obsidian hands your line, and the vault's name if you set one, to Obsidian on this computer through its `obsidian://` address. Nothing else leaves the extension.

Never recorded: page titles, page text, anything you type on a page (the key you hold at the pause is known only while you hold it), full addresses, video ids, search terms, or where on a page you scrolled to (only how far, summed over a minute). The address of a page is reduced to *site + kind of page* in one function (`src/core/sighting.js`) and goes no further. There are no network requests, no remote code and no web fonts; text uses the system's fonts.

## Permissions, and why

| Permission | Why |
|---|---|
| `storage` | Signals, settings, words, journal lines, the daily tallies and the activity log, all local. |
| `alarms` | One alarm a minute, only while a watched tab is visible and focused, to count dwell. And when loaded unpacked, one a minute to check whether the folder has moved on. The service worker sleeps between events. |
| `scripting` | Registers the page script for exactly the watched sites, so no code runs anywhere else, and adds it to watched tabs already open at install or reload. |
| Host access to `youtube.com`, `x.com`, `twitter.com` (https) | To show the overlay there and see those tabs change page, including in-page navigation. twitter.com is x.com under its old name. |
| Optional host access (`https://*/*`) | Asked per site, only when you add one to the watched list. |

One packaged file is web-accessible: `src/overlay/overlay.css`, so the page script can read the overlay's look into its closed shadow root. Chrome serves it at a random address made fresh each browser session (`use_dynamic_url`), so a page can't probe for the extension by it.

Open in Obsidian points the tab at an `obsidian://` address (`tabs.update`), which Chrome hands to the app while the page stays put. That needs no permission.

Knowing whether it was loaded unpacked (`management.getSelf`) needs no permission, and reading its own `.git/HEAD` is a read of its own folder, not a network request.

There is no `tabs`, `history`, `webNavigation`, `management` or `<all_urls>` permission. Page changes, including YouTube's and X's in-page navigation, come from `tabs.onUpdated`, which reports the address only for sites the extension has host access to.

## How it's built

Plain ES modules with JSDoc types, no build step. Each folder under `src/` names what its code may touch, and a test holds it to that:

- **core**: pure and browser-agnostic. It never calls `chrome.*` or the DOM, and runs under `node --test`.
- **overlay**: the look, DOM only, in a closed Shadow DOM, so it is browser-agnostic too.
- **shell**: everything that calls `chrome.*`: the service worker, the page script, the options page and the popup. Of these, only `store.js` touches storage.

Two gates, both in the core. Inbound, `sighting.js` reduces a URL to a **sighting** (site + kind of page), and nothing past it sees the URL. Outbound, `cue.js` names every message that crosses between page and shell. To the page goes a **cue**: the rung, its words, the signal line and the pause settings. Back comes a **choice**: a practice taken, a chosen window, or Keep watching (one more in the run). A **dismissal** (keep watching, back on purpose) stays in the page. The overlay settles every cue it receives against what ships, by one rule, so a cue from an older service worker never breaks a button.

[`docs/design.md`](docs/design.md) has how it works at the human level and at the code level, with every arrow traced to a line, and how the structure holds Christopher Alexander's fifteen properties.

```mermaid
flowchart LR
  subgraph tab["watched tab (content scripts)"]
    page["shell/page.js<br/>attention, choices"]
    overlay["overlay/<br/>whisper · veil · pause"]
  end
  subgraph shell["shell (chrome.*)"]
    bg["background.js<br/>service worker"]
    store["store.js<br/>the only way into storage"]
    sites["sites.js"]
    current["current.js<br/>keeps itself current"]
    wsrc["words.js"]
    ui["options/ · popup/"]
  end
  subgraph core["core (pure, node --test)"]
    sighting["sighting.js<br/>URL to site + kind"]
    cue["cue.js<br/>cue, choice, messages"]
    state["state.js<br/>CoreState, rung due"]
    signals["signals.js"]
    drift["drift.js"]
    words["words.js"]
    settings["settings.js"]
    readout["readout.js<br/>what Now shows"]
    history["history.js<br/>daily tallies"]
    activity["activity.js<br/>the activity log"]
    vocab["vocabulary.js"]
    stamp["stamp.js<br/>the folder's commit"]
  end
  page -- "attention, choice" --> bg
  bg -- "cue" --> page
  page --> overlay
  bg --> sighting & state & cue & words & vocab & history & activity
  bg --> store & sites & wsrc & current
  current --> stamp & store
  ui --> store & sites & wsrc & sighting & settings & words & state & cue & readout & history & activity & vocab
  ui -- "chosen window" --> bg
  wsrc --> store
  store --> state & settings & history & activity
  readout --> signals & drift & state
  history --> signals
  state --> signals & drift
  cue --> words & drift
  settings --> sighting
  signals & drift & words & cue & settings & readout & history --> vocab
```

| Path | What it holds |
|---|---|
| `src/core/vocabulary.js` | The names: signals, rungs, practices, moments, and their constants |
| `src/core/settings.js` | What a person tunes: defaults, bounds, validation; each site's limits |
| `src/core/sighting.js` | The inbound gate: URL (or a typed site) to site + kind of page; twitter.com folded into x.com |
| `src/core/cue.js` | The outbound gate: what a cue holds, every message page and shell trade |
| `src/core/state.js` | `CoreState`: watched tabs and their attention, turned into signals per site; when a rung is due |
| `src/core/signals.js` | Signal accounting for one site: chain, dwell, returns, hops, rest |
| `src/core/drift.js` | Drift, rung selection, recurrence, signal lines |
| `src/core/readout.js` | What the Now panel shows: each site's signals against limits, drift, the rung it would bring, the run |
| `src/core/history.js` | The daily tally per site: time, peaks, rungs, practices, chosen windows; 30 days, pruned on write |
| `src/core/activity.js` | The activity log: what a change of the core state means as events (arrive, rung, answer, rest, focus, scroll); each day bounded; the export |
| `src/core/words.js` | Words parsing, precedence and no-repeat rotation |
| `src/core/stamp.js` | The stamp: which commit the folder is at, read from `.git`; when a reload is due |
| `src/overlay/overlay.js`, `overlay.css` | The look and its interactions, DOM only; its gate settles every cue against what ships |
| `src/shell/background.js` | Service worker: listeners, the flow from event to cue |
| `src/shell/page.js` | Content script: reports attention and, each minute, how far you scrolled; shows cues, returns choices; an orphaned copy stands down |
| `src/shell/current.js` | Unpacked only: reloads the extension when its folder moves on |
| `src/shell/store.js` | Storage, under the vocabulary's names; the only module that touches it |
| `src/shell/sites.js`, `words.js` | Site registration and permissions; reading the words files |
| `src/shell/options/`, `src/shell/popup/` | Settings page (Now with each site's limits on its meters, the history strip, words, the rungs, sites, what it keeps) and toolbar popup |

## Tests

```sh
npm install           # only for the end-to-end tests (Playwright)
npm test              # core, store and structure: drift, rungs, decay and reset, chosen window, words, history, the gates and layers
npx playwright install chromium
npm run test:e2e      # the unpacked extension in headless Chromium
```

The end-to-end tests run in a throwaway profile. Stand-in pages are served over local HTTPS on the watched sites' own hostnames, and every other hostname resolves to nowhere, so nothing reaches the network. They navigate the way YouTube and X do (`history.pushState`), and check that each rung appears, that the veil features one practice and Keep watching waits 4 then 8 seconds in a run without resetting the signals (and History counts it), that a practice's afterwards is followed, that the page hears no letter while the cover is up, that a let-go breath drains and a full one passes, that any held key passes it without the ring focused (and the page's own listeners never hear it), that Shift latches a key's hold hands free to pass on its own (logged as latched) while Shift alone or its auto-repeat does nothing, and that any key, Escape, a chord, a press on the ring or the cover, or the window blurring lets it go, starting no hold of its own, that a chosen window goes quiet, that a journal line is kept, that "close the tab" closes it, that a breath already filling when you step away passes nothing under the leave card, that an unwatched site gets nothing, that words precedence holds with a real `words.local.txt`, that the settings page follows the signals live and keeps today's tally, that YouTube and X each climb at their own limits (and the markers on the meters say default or own, and reset), that the page saves as you go (words on leaving their box, afterwards, sites by name), that a twitter.com page counts toward x.com, that a commit to a git copy of the extension reloads it within the alarm (and nothing else does), that an open watched tab then gets a working overlay while the old one stands down and the open page isn't counted again, that a cue from an older worker (no afterwards, no featured) still lets Done end the card, that a veil left on x.com brings the pause to youtube.com in a new tab still loading (saying why), and to x.com again once its tab is closed, that a practice, a passed breath or a rest clears what is owed (including on coming back to the tab you left), that X climbs to its pause at its own limits even in a tab still loading, that one practice records once whether its Done is clicked twice or pressed and then clicked, and that the activity log follows a route (scrolling a feed, a stretch of attention, posts, the veil, the dodge to youtube.com, the owed pause and the breath that answers it) and exports it in order with the settings and history, with no journal and no address in it, and that Clear activity leaves the journal.

`tools/icons.mjs` redraws the icons.

## License

MIT
