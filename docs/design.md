# Design

> Notice when attention has gone from chosen to pulled. Answer with the body, in your own words. Push back only as hard as the drift has earned.

This page is the extension's outer spine: how it works, first in its own words and then in its code, and how its structure holds Christopher Alexander's fifteen properties of living structure. Every file:line below was checked against the code as of this page's last change.

## How it works, in ten seconds

```mermaid
flowchart LR
  P["a page on a watched site"] --> S["sighting<br/>site + kind of page;<br/>the address stops here<br/>(twitter.com is x.com)"]
  S --> G["signals<br/>chain · dwell · returns · hops"]
  G --> D["drift<br/>the strongest signal<br/>over the site's limit"]
  D --> R["rung<br/>whisper · veil · pause"]
  R --> B["practice<br/>breath · posture · walk · journal"]
  B -->|"every signal starts over"| G
  R -.->|"back, on purpose"| W["chosen window<br/>everything stays quiet"]
```

A page on a watched site becomes a **sighting**: just the site and the kind of page. Sightings and attention add up to four **signals**. **Drift** is the strongest signal over its limit. As drift climbs, the overlay answers with a higher **rung**. A **practice** taken starts every signal over. A **chosen window** keeps everything quiet for minutes you declare.

## How it works, in code

Each arrow is a call or a message. A dotted arrow is a value handed on.

```mermaid
flowchart TD
  A["tabs.onUpdated · info.url"] --> B["seePage"]
  P["page.js · MESSAGE.attention"] --> C["attend"]
  M["alarm 'dwell'"] --> D["tick"]
  T["tabs.onRemoved"] --> U
  B --> G["toSighting · pageKey (inbound gate)"]
  C --> G
  G -.->|sighting| H
  B --> U["update: load → change → rungDue → save state + tally"]
  C --> U
  D --> U
  U -->|change| H["onTabPage · onTabAttention · onTick · onTabClosed"]
  H -->|"directly, or through settle"| K["countOutsideWindow (the chosen window, checked once)"]
  K --> J["onPage · onArrive · onStay (signals)"]
  U --> L["limitsFor (the site's limits)"]
  L --> R["rungDue → signalValues → driftOf → nextRung → rungFor"]
  R -.->|show| X["sendCue → cueFor (pickLine, signalLine)"]
  X -->|"MESSAGE.cue"| Y["page.js → overlay show"]
  Y --> Z1["showWhisper"]
  Y --> Z2["showVeil → takePractice"]
  Y --> Z3["showPause → holdRing → showChoice"]
  Z2 -->|"choice: practice"| Q["page.js send"]
  Z3 -->|"choice: practice / chosen-window"| Q
  Q -->|"MESSAGE.practice"| PR["practice → update(onPractice) → afterPractice"]
  Q -->|"MESSAGE.chosenWindow"| CW["chooseWindow → update(onChosenWindow) → onPractice"]
```

| Arrow | Proof |
|---|---|
| tabs.onUpdated → seePage | `src/shell/background.js:52–53` |
| page.js report → attend | `src/shell/page.js:63`, `src/shell/background.js:67–68` |
| alarm → tick | `src/shell/background.js:60–61` |
| tabs.onRemoved → update(onTabClosed) | `src/shell/background.js:56–57` |
| seePage and attend → toSighting, pageKey | `src/shell/background.js:92–93, 103–104` |
| seePage, attend, tick → update | `src/shell/background.js:94, 105, 117` |
| update → change | `src/shell/background.js:171–174` |
| change → onTabPage, onTabAttention, onTick | `src/shell/background.js:95, 107–108, 118` |
| → countOutsideWindow, directly or through settle | `src/core/state.js:102, 120` (directly); `:98, 125, 143, 157` (settle) → `:247` |
| countOutsideWindow → onPage, onArrive, onStay | `src/core/state.js:102, 120, 248` (the change each passes), `:226–230` (where it is applied) |
| update → limitsFor → rungDue | `src/shell/background.js:182`; `src/core/settings.js:72–74` |
| rungDue → signalValues → driftOf → nextRung → rungFor | `src/core/state.js:201–204`; `src/core/drift.js:55` |
| show → sendCue → cueFor | `src/shell/background.js:184, 190, 197`; `src/core/cue.js:97, 116` |
| MESSAGE.cue → page.js → overlay show | `src/shell/background.js:200–201`; `src/shell/page.js:74` |
| show → the three rungs | `src/overlay/overlay.js:59, 63, 64` |
| showVeil → takePractice; showPause → holdRing → showChoice | `src/overlay/overlay.js:234, 293–295` |
| choice → page.js send | `src/overlay/overlay.js:270, 294, 465, 477`; `src/shell/page.js:25` |
| MESSAGE.practice → practice → onPractice → afterPractice | `src/shell/background.js:70–71, 128`; `src/core/state.js:170` |
| MESSAGE.chosenWindow → chooseWindow → onChosenWindow → onPractice | `src/shell/background.js:73–74, 147`; `src/core/state.js:184` |

## Levels of scale, as nested centers

Each folder names what its code may touch, and `test/layers.test.js` holds them to it. The core is pure. The overlay touches the DOM and nothing else. The shell is the only code that calls `chrome.*`, and within it only `store.js` touches storage.

```mermaid
flowchart LR
  subgraph PAGE["a watched tab"]
    PG["shell/page.js"]
    subgraph SHADOW["closed Shadow DOM"]
      OV["overlay/<br/>overlay.js · overlay.css"]
    end
  end
  subgraph SHELL["shell: chrome.*"]
    BG["background.js (center)"]
    ST["store.js<br/>the only way into storage"]
    SI["sites.js · words.js"]
    UI["options/ · popup/"]
  end
  subgraph CORE["core: pure"]
    IN["sighting.js<br/>inbound gate"]
    OUT["cue.js<br/>outbound gate"]
    ST2["state.js · signals.js · drift.js · words.js · settings.js<br/>readout.js · history.js"]
    VOC(("vocabulary.js"))
  end
  PG -- "attention, choice" --> BG
  BG -- "cue" --> PG
  PG --> OV
  BG --> ST & SI
  UI --> ST & SI
  UI -- "chosen window" --> BG
  BG --> IN & OUT & ST2
  ST --> ST2
  OUT & ST2 --> VOC
```

## The fifteen properties

| Property | How the code holds it | Evidence |
|---|---|---|
| Levels of scale | manifest → three folders named for what they may touch → modules → sections within a module → pure `(state, …, now)` functions. The overlay has its own middle level: a stage, then one group per rung. | `test/layers.test.js:1–6`; `src/overlay/overlay.js:74, 210, 224, 278, 473`; `src/core/signals.js:78–111` |
| Strong centers | `vocabulary.js` is the glossary everything names itself from; `background.js` is the shell's center; `CoreState` names what the core holds. | `src/core/vocabulary.js:1–11`; `src/shell/background.js:1–4`; `src/core/state.js:3` |
| Thick boundaries | Inbound: the URL stops at the sighting. Outbound: every message type is a `MESSAGE` name, and choices that cross are separate from dismissals that stay in the page. Storage: one module. Look: a closed shadow root. | `src/core/sighting.js:90–95`; `src/core/cue.js:34–40, 73–78`; `test/core/gate.test.js`; `src/shell/store.js:1–2`; `src/overlay/overlay.js:82` |
| Alternating repetition | The same event shape at each scale, each with its own difference: `onPage` / `onArrive` / `onStay` in signals; `onTabPage` / `onTabAttention` / `onTick` / `onTabClosed` in state. | `src/core/signals.js:78, 92, 108`; `src/core/state.js:93, 115, 138, 155` |
| Positive space | What sits between modules is shaped: `Cue`, `Offer`, `Choice`, `Dismissal`, `Message`; storage keys behind named accessors. | `src/core/cue.js:55–84`; `src/shell/store.js:24–138` |
| Good shape | A record in, a record out; `cueFor` takes one object; the overlay's rungs each take `(stage, cue)`. | `src/core/cue.js:94`; `src/overlay/overlay.js:213, 227, 286` |
| Local symmetries | `afterRest` / `afterPractice`; `loadX` / `saveX` in the store; `showWhisper` / `showVeil` / `showPause`. | `src/core/signals.js:61, 141`; `src/shell/store.js:27–67`; `src/overlay/overlay.js:213, 227, 286` |
| Deep interlock | Words groups are the rungs, practices and moments (`GROUPS`); the veil shows the cue's offers; step away is a walk; a passed pause is a breath practice. | `src/core/words.js:20`; `src/overlay/overlay.js:233, 476–477, 294` |
| Contrast | The core has no `chrome.*` and no DOM; the overlay has the DOM and no `chrome.*`; the shell is all `chrome.*`. | `test/layers.test.js:18–31` |
| Gradients | Rungs at 1× / 1.5× / 2×; the cover's `dim` → `dark`; the cost of passing grows: nothing → a few seconds → a breath. | `src/core/vocabulary.js:38`; `src/overlay/overlay.css` (`.cover.dim`, `.cover.dark`) |
| Roughness | `kindOf`'s path heuristics; a pause may replace an unanswered veil; `topRung: 'invite'`. | `src/core/sighting.js:78–82`; `src/overlay/overlay.js:60–62`; `src/core/settings.js:28` |
| Echoes | `==` equations across vocabulary, sighting, settings, state, cue, store and overlay; the README's rung costs match the code. | `src/core/cue.js:3–12`; `src/core/state.js:3`; `src/overlay/overlay.js:8–10` |
| The void | Core files of 50–234 lines, most under 140; section rules in background, store and overlay; the overlay's CSS in its own file. | `src/overlay/overlay.css`; `src/shell/store.js:24` |
| Simplicity and inner calm | No build step. One path through `update()`: load → change → find rungs due → tally the day → save the signals and the tally in one `storage.local` write → keep the alarm. | `src/shell/background.js:171–192` |
| Not-separateness | The overlay speaks only words from the words system (its own lines are the moments `choose`, `thanks`, `leave`); nothing dead-ends (the old `'back'` choice is gone). Practice labels and hints are fixed text, named once. | `src/core/vocabulary.js:35`; `src/overlay/overlay.js:271, 455, 480`; `src/core/cue.js:47–52` |

## Names, as equations

New or renamed in v1.1, each said in names already earned:

- `CoreState == signals per site + rung memory per site + chosen window + watched tabs` (was `AttentionState`; `attending` stays the visible-and-focused boolean)
- `rungDue == drift → nextRung for one site, now` (was `decide`)
- `cover == the full-screen layer a veil or pause draws on` (was the `.veil` element). Its depths `v2` / `v3` are now `dim` / `dark`, not `veil` / `pause`: the dark depth also carries the cards after a veil practice, so `pause` would have named two things.
- `stage == host element + closed shadow root + whisper line + cover`
- `offer == practice + its label and hint + its words` (a cue's `offers`)
- `choice == what crosses to the shell: a practice taken, or a chosen window`
- `dismissal == the person goes back to the page now: keep-watching, or on-purpose`
- `moment == a turn in the overlay that speaks a line: choose, thanks, leave`
- `item == one video or a single post` (the page kind that was `watch`, which collided with "watched site")
- `waiting button == a quiet button that can be pressed only after a wait` (was `quiet`, which collided with the chosen window's quiet)
- `RETURNS_SPAN_MINUTES` (was `RETURNS_WINDOW_MINUTES`, which collided with the chosen window)
- `settings.js` holds what a person tunes; `vocabulary.js` holds only the names and their constants
- `run == attention on a site since its last rest` (`runStart` is when it began; a practice is not a rest)
- `readout == per watched site: signals against the site's limits + drift + the rung it would bring + the run; plus the chosen window` (the options page's Now)
- `tally == minutes on a site + each signal's peak + each rung shown + each practice + chosen windows started`, one per site per day, 30 days
- `spanOf == the part of a span of attention that counts: all of it, up to MAX_SPAN_MINUTES (3)`; dwell and the daily tally both measure time with it; past the cap, the span ends and now is an arrival, so a sleep as long as a rest is a rest
- `toolbarWindows == chosen windows started from the toolbar, on no site` (per day)

New in v1.2:

- `hold == the breath ring filling while one key, or the pointer, stays down`; keys are heard on the window's capture phase, ahead of the site's listeners on its document. Tab, Escape, Shift, Caps Lock, the function keys, Space or Enter on a focused button, and any key with Ctrl, Alt or Cmd are not the hold's; the page loses a keyup only when the hold kept its keydown
- `owner == what started the hold: the pointer, or one key's code`; only the owner's release ends the hold, and a key's auto-repeat never starts or speeds one. Focus moving off a control in the overlay lets the ring drain, but the owner keeps its key until it comes up, so its repeats can't press the button that has focus
- `alias == another hostname for a site; never a site of its own` (`ALIASES`: twitter.com → x.com). `siteOf` and `normalizeSites` fold it in at the inbound gate; anything stored under an alias is dropped on read
- `a site's limits == its defaults + your own for that site` (`limitsFor`), where `its defaults == what ships: DEFAULT_LIMITS, with the site's SITE_LIMITS row over them` (`defaultLimitsFor`) and `siteLimits == your own, per site and signal`. Nothing for every site is stored or tuned; v1's one set of limits becomes each watched site's own where it differs from what ships, except on a site with a shipped row (x.com), and its key is dropped (`settleSettings`, on install and update)
- `default == what ships`, `own == yours`: what each Limits slider says its value is; `Use defaults == clear the site's own`, so it always restores what ships
