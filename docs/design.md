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

A veil or pause you saw and left without an answer is **owed**: closing its tab, going to another page in it, or looking at another tab or window. A page changing in a tab you aren't looking at (autoplay in the background) counts only once it is in front of you. While a rung is owed, every watched page in front of you, on any watched site, opens on it one step higher (veil → pause; the pause stays the pause), whatever that site's own drift. An answer on any tab (a practice, back on purpose, Keep watching) clears it, and so does a rest: ten minutes away from every watched site.

```mermaid
flowchart TD
  D["veil or pause drawn on a tab"] -->|"its tab has attention"| UP["up, seen"]
  D -.->|"left before you ever looked: owes nothing"| N["nothing owed"]
  UP -->|"answered on any tab:<br/>a practice · back on purpose · Keep watching"| N
  OW -->|"answered anywhere, the toolbar's chosen window too"| N
  UP -.->|"a self-reload takes the cover off: owes nothing"| N
  UP -->|"left: tab closed · another page or a reload ·<br/>attention to another tab, window or app"| OW["owed<br/>rung · site · since"]
  OW -->|"back to the same tab within 10 s, a glance:<br/>takes back only this leaving"| UP
  OW -->|"any watched tab in front of you,<br/>unless it already shows the pause"| P2["stepUp: veil → pause, pause stays pause<br/>no site's own drift meanwhile<br/>(invitation only stays an invitation)"]
  P2 -->|"drawn"| UP
  P2 -.->|"not drawn yet: again at the next event"| OW
  OW -->|"a rest: 10 minutes away from every watched site"| N
```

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
  U --> FR["forgetRested (a rest measured from before the change)"]
  U --> OD["owedDue: a rung owed governs; on a tab in front of you, stepUp (owedLine)"]
  U --> L["limitsFor (the site's limits)"]
  L --> R["rungDue → signalValues → driftOf → nextRung → rungFor"]
  R -.->|show| X["sendCue → cueFor (pickLine, signalLine)"]
  OD -.->|show| X
  X -->|"MESSAGE.cue"| Y["page.js → overlay show"]
  Y -.->|"reply: shown?"| SH["onRungShown (up) · or onRungMissed (forget the rung)"]
  H -->|"a rung seen up, left"| LV["leave → owed"]
  Y --> Z1["showWhisper"]
  Y --> Z2["showVeil (featured + three, keepWatching) → takePractice → afterwards"]
  Y --> Z3["showPause → holdRing → afterwards (showChoice …)"]
  Z2 -->|"choice: practice / keep-watching"| Q["page.js send"]
  Z3 -->|"choice: practice / chosen-window"| Q
  Q -->|"MESSAGE.practice"| PR["practice → update(onPractice) → afterPractice; afterwards close → the tab goes"]
  Q -->|"MESSAGE.chosenWindow"| CW["chooseWindow → update(onChosenWindow) → onPractice"]
  Q -->|"MESSAGE.keepWatching"| KW["keepWatching → update(onKeepWatching) → kept + 1; tally"]
```

| Arrow | Proof |
|---|---|
| tabs.onUpdated → seePage | `src/shell/background.js:64–65` |
| page.js report → attend | `src/shell/page.js:97`, `src/shell/background.js:80–81` |
| alarm → tick | `src/shell/background.js:72–73` |
| tabs.onRemoved → update(onTabClosed) | `src/shell/background.js:68–69` |
| seePage and attend → toSighting, pageKey | `src/shell/background.js:108–109, 125–126` |
| seePage, attend, tick → update | `src/shell/background.js:110, 127, 145` |
| update → change | `src/shell/background.js:214–217` |
| change → onTabPage, onTabAttention, onTick | `src/shell/background.js:111, 133–134, 146` |
| → countOutsideWindow, directly or through settle | `src/core/state.js:139, 160` (directly); `:132, 179, 215, 229` (settle) → `:414` |
| countOutsideWindow → onPage, onArrive, onStay | `src/core/state.js:139, 160, 415` (the change each passes), `:393–397` (where it is applied) |
| update → limitsFor → rungDue | `src/shell/background.js:239`; `src/core/settings.js:74–76` |
| rungDue → signalValues → driftOf → nextRung → rungFor | `src/core/state.js:288–291`; `src/core/drift.js:78` |
| show → sendCue → cueFor | `src/shell/background.js:235, 241, 246, 291`; `src/core/cue.js:126, 153` |
| MESSAGE.cue → page.js → overlay show | `src/shell/background.js:293–296`; `src/shell/page.js:121` |
| show → the three rungs | `src/overlay/overlay.js:112, 116, 117` |
| showVeil → takePractice; showPause → holdRing → afterwards → showChoice | `src/overlay/overlay.js:328, 335, 416–418, 613` |
| choice → page.js send | `src/overlay/overlay.js:353, 393, 417, 596, 629`; `src/shell/page.js:39` |
| MESSAGE.practice → practice → onPractice → afterPractice | `src/shell/background.js:83–84, 156`; `src/core/state.js:243` |
| MESSAGE.keepWatching → keepWatching → onKeepWatching → kept + 1, tallyKeepWatching | `src/shell/background.js:86–87, 166–170`; `src/core/state.js:256`; `src/core/signals.js:168` |
| MESSAGE.chosenWindow → chooseWindow → onChosenWindow → onPractice | `src/shell/background.js:89–90, 184`; `src/core/state.js:271` |
| update → owedDue → owedNow, stepUp; the cue's quiet line → owedLine | `src/shell/background.js:232–236`; `src/core/state.js:303, 320, 323`; `src/core/drift.js:66, 93`; `src/core/cue.js:153` |
| overlay show → reply shown → onRungShown, or onRungMissed | `src/overlay/overlay.js:105–120`; `src/shell/page.js:120–125`; `src/shell/background.js:246–253, 300`; `src/core/state.js:352, 369` |
| attention lost, or ended by another tab gaining it → loseAttention → leave → owe; another page → owe (the cover stays); a tab closed, a fresh page → drop | `src/core/state.js:136, 159, 167, 178, 200, 230, 432, 446, 459` |
| page.js report → attend: places only a tab not yet known; a fresh page (or one back from the back-forward cache) → onFreshPage | `src/shell/page.js:94–97, 105–111`; `src/shell/background.js:133`; `src/core/state.js:197` |
| a self-reload → takeCarried → withoutCovers | `src/shell/store.js:181`; `src/core/state.js:470` |
| update → forgetRested (a rest measured from before the change) | `src/shell/background.js:218`; `src/core/state.js:339` |
| practice, chosen window, Keep watching → answered (nothing owed) | `src/core/state.js:242, 257, 479` |

## Keeping current

Loaded unpacked, the extension runs code from its folder, but in two halves that load at different times. Chrome reads the page script from disk on every page load; the service worker keeps the code it had when it last loaded. After a pull, the two can differ (#12). Two things close that gap: the extension reloads itself when its folder moves on, and the overlay settles every cue it receives against what ships, so even a stale cue can't break a button.

```mermaid
flowchart TD
  L["onInstalled · onStartup"] --> LD["loaded: takeCarried · note the stamp · keep alarm 'current'"]
  L --> SY["syncSites → registerSites → executeScript into open watched tabs"]
  A["alarm 'current' (a minute)"] --> CH["check: readStamp → reloadDue?"]
  CH -->|"the folder moved on"| CA["carrySession → runtime.reload"]
  CA -.->|"the next copy"| L
  SY --> PG["page.js, new copy: says it ARRIVED"]
  PG -.->|"on the page's document"| OLD["page.js, old copy: live()? no → standDown, overlay off"]
  CUE["MESSAGE.cue, from a worker of any version"] --> G["overlay show → settleCue (the gate) → the rungs"]
```

| Arrow | Proof |
|---|---|
| onInstalled, onStartup → loaded, syncSites | `src/shell/background.js:48–56` |
| loaded → takeCarried, note the stamp, keep the alarm (unpacked only) | `src/shell/current.js:24–30`; `src/shell/store.js:147–182` |
| syncSites → registerSites → executeScript into open watched tabs | `src/shell/sites.js:26, 41–47` |
| alarm 'current' → check | `src/shell/background.js:74` |
| check → readStamp → reloadDue → carrySession → runtime.reload | `src/shell/current.js:33–43, 49–56`; `src/core/stamp.js:22, 29, 43, 59` |
| new page script → ARRIVED → old copy live() → standDown → overlay off | `src/shell/page.js:27, 66–76, 113–114`; `src/overlay/overlay.js:123–125` |
| MESSAGE.cue → settleCue → the rungs | `src/shell/page.js:121`; `src/overlay/overlay.js:61, 81, 91, 105` |

The stamp is the commit the folder is checked out at: `.git/HEAD`, resolved through its ref (or `packed-refs`). A pull that changes any file moves it, so one read of two small files stands for every file. Only an unpacked install (`management.getSelf().installType === 'development'`) checks it; a folder that is not a git checkout has no stamp and never reloads, and neither does one with a rebase stopped part way (`UNSETTLED`), whose HEAD has moved before its files are whole. The stamp read at load lives in `storage.session`, since the worker stops between events and a variable would be gone. A reload clears `storage.session`, so the tabs and the page salt are carried across it in `storage.local`; without that, every open watched tab would count its page again. It is the one time the salt and the page keys touch disk: for the second or two the reload takes, taken back and deleted on the next load, and dropped unread if older than a minute. The new page script says it has arrived only where an overlay is already on the page, so a page hears nothing it couldn't already see.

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
| Levels of scale | manifest → three folders named for what they may touch → modules → sections within a module → pure `(state, …, now)` functions. The overlay has its own middle level: a stage, then one group per rung. | `test/layers.test.js:1–6`; `src/overlay/overlay.js:133, 298, 313, 401, 604`; `src/core/signals.js:82–115` |
| Strong centers | `vocabulary.js` is the glossary everything names itself from; `background.js` is the shell's center; `CoreState` names what the core holds. | `src/core/vocabulary.js:1–11`; `src/shell/background.js:1–4`; `src/core/state.js:3` |
| Thick boundaries | Inbound: the URL stops at the sighting. Outbound: every message type is a `MESSAGE` name, and choices that cross are separate from dismissals that stay in the page. Storage: one module. Look: a closed shadow root. Into the overlay: every cue settled against what ships, by one rule. | `src/core/sighting.js:90–95`; `src/core/cue.js:39–46, 96–102`; `test/core/gate.test.js`; `src/shell/store.js:1–2`; `src/overlay/overlay.js:141`; the overlay's own gate, `src/overlay/overlay.js:48–91` |
| Alternating repetition | The same event shape at each scale, each with its own difference: `onPage` / `onArrive` / `onStay` in signals; `onTabPage` / `onTabAttention` / `onTick` / `onTabClosed` in state. | `src/core/signals.js:82, 96, 112`; `src/core/state.js:127, 152, 210, 227` |
| Positive space | What sits between modules is shaped: `Cue`, `Offer`, `Choice`, `Dismissal`, `Message`; storage keys behind named accessors. | `src/core/cue.js:72–108`; `src/shell/store.js:25–139` |
| Good shape | A record in, a record out; `cueFor` takes one object; the overlay's rungs each take `(stage, cue)`. | `src/core/cue.js:123`; `src/overlay/overlay.js:301, 321, 409` |
| Local symmetries | `afterRest` / `afterPractice`; `loadX` / `saveX` in the store; `showWhisper` / `showVeil` / `showPause`. | `src/core/signals.js:65, 145`; `src/shell/store.js:28–68`; `src/overlay/overlay.js:301, 321, 409` |
| Deep interlock | Words groups are the rungs, practices and moments (`GROUPS`); the veil shows the cue's offers, featuring one by the words' own rotation; step away is a walk; a passed pause is a breath practice; every practice ends in its afterwards, and walk's old setting became one case of it. | `src/core/words.js:20`; `src/overlay/overlay.js:333, 624–629, 417` |
| Contrast | The core has no `chrome.*` and no DOM; the overlay has the DOM and no `chrome.*`; the shell is all `chrome.*`. | `test/layers.test.js:18–31` |
| Gradients | Rungs at 1× / 1.5× / 2×; the cover's `dim` → `dark`; the cost of passing grows: nothing → a few seconds → a breath. | `src/core/vocabulary.js:58`; `src/overlay/overlay.css` (`.cover.dim`, `.cover.dark`) |
| Roughness | `kindOf`'s path heuristics; a pause may replace an unanswered veil; `topRung: 'invite'`. | `src/core/sighting.js:78–82`; `src/overlay/overlay.js:113–115`; `src/core/settings.js:30` |
| Echoes | `==` equations across vocabulary, sighting, settings, state, cue, store and overlay; the README's rung costs match the code. | `src/core/cue.js:3–15`; `src/core/state.js:3`; `src/overlay/overlay.js:8–10` |
| The void | Core files of 61–211 lines, most under 140, and `state.js` at 489, which now holds the tabs and what they owe (a candidate to split, at `owed`); section rules in background, store and overlay; the overlay's CSS in its own file. | `src/overlay/overlay.css`; `src/shell/store.js:25` |
| Simplicity and inner calm | No build step. One path through `update()`: load → change → find rungs due (a rung owed first) → show them → tally the day and what was drawn → save the signals and the tally in one `storage.local` write → keep the alarm. | `src/shell/background.js:214–260` |
| Not-separateness | The overlay speaks only words from the words system (its own lines are the moments `choose`, `thanks`, `leave`); nothing dead-ends (the old `'back'` choice is gone). Practice labels and hints are fixed text, named once. | `src/core/vocabulary.js:38`; `src/overlay/overlay.js:614, 585, 639`; `src/core/cue.js:56–69` |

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

New in v1.3:

- `featured == the practice the veil offers first, with its icon, its words and a one-line action`; it rotates by `pickLine`, the words' own never-twice-running rule, under the rotation key `featured practice`, and only on a veil
- `kept == Keep watchings in this run, per site` (in `SiteSignals`, beside `runStart`); a rest, a practice or a chosen window (which starts with a practice's reset) resets it, and it never resets a signal. `keepWaitSeconds(kept) == KEEP_WAIT_SECONDS (4) × (1 + kept)`
- `keep-watching` is now a choice too: it crosses to the shell (one more in the run, and the day's `keptWatching`) as well as staying in the page as a dismissal
- `afterwards == what the page does once a practice is done: back, choose, veiled or close`, per practice (`settings.afterwards`); it generalises `walkTab`, whose `closed` becomes walk → close. `Step away == leaving, as a walk`: close if walk's afterwards is close, otherwise veiled
- `ICONS`: the four practices as thin line drawings, inline SVG in the overlay, stroked in the accent colour
- the cover's key guard: while the cover is up, the page's listeners on its document hear no key but Tab, Escape and chords (#9); propagation stops at the window's capture phase, the key's own action doesn't

New in v1.3, the settings page:

- `the settings page == five questions, in order: how am I doing, what does it say, what happens when, where does it watch, what does it keep`; every change saves as it is made (`changeSettings`, one queue, a quiet `saved`), the words on leaving their box
- `limit marker == a site's limit for one signal, as a native range input laid on that signal's meter`; one scale per signal (0 to its largest limit) for the fill, the marker and the veil and pause ticks; the marker in hand keeps its value through a redraw. The separate Limits section is gone
- the breath's veil action is `press, then hold any key`; its card says `hold any key` (`cardHint`)

New in v1.4:

- `stamp == HEAD, resolved to its commit`: which commit the unpacked folder is checked out at (`src/core/stamp.js`)
- `loaded stamp == the stamp read when this copy of the code loaded`; `reloadDue == both stamps known and different`
- `carried session == storage.session, handed to the next copy through storage.local across a self-reload` (`carrySession`, `takeCarried`)
- `SHIPPED == the cue an all-default shell sends, before any words`; `settleCue == every field a cue lacks, or holds in another kind, takes what SHIPPED has` (the overlay's gate, #12). `test/core/settle.test.js` holds `SHIPPED` to `cue.js` and `settings.js`, and fails when a cue grows a field with nothing shipped behind it
- `ARRIVED == a new page script's word, on the page's document, that it has taken over`; `standDown == an orphaned page script takes its overlay off the page and stops listening`

New in v1.5:

- `up == the veil or pause a tab's page is showing, not yet answered` (`TabPlace.up`, in `storage.session`). It goes with its cover (the tab closes, a new document loads in it, `onFreshPage`, or the extension reloads itself, `withoutCovers`) or with an answer; in-page navigation keeps the cover, so it keeps `up` too; `seen` while the tab has attention. A rung drawn in a tab you never looked at was never in front of anyone, and leaving it owes nothing
- attention is one tab's at a time: a tab gaining it ends any other's (`loseAttention`), whichever tab's report comes first. A page's own report places its tab only when the tab isn't known yet: its sender's address is where the page loaded, not where in-page navigation took it. Its first report is `fresh`: a new document, with no cover on it (`onFreshPage`), so a reload at the same address can't keep a rung that is no longer drawn; a page leaving for the back-forward cache closes its overlay, and coming back reports fresh too. A fresh page in front of you is due at once
- `glance == attention away from a veil or pause and back to the same tab within GLANCE_SECONDS (10)`: the address bar, a notification, a look at another window. It takes back only its own leaving (`up.left` keeps what was owed before); a rung drawn elsewhere meanwhile and left is still owed
- `answer == a practice, a chosen window (back on purpose), or Keep watching`
- `owed == a veil or pause seen and left without an answer` (`CoreState.owed`: rung, site, since; in `storage.local`, so it outlives the worker). `left == its tab closed, went to another page, or lost attention` (to another tab, window or app). A page changing in a tab without attention leaves nothing; a higher rung already owed stays as it is
- `stepUp == the rung an owed rung comes back as: veil → pause, pause → pause`. While owed, it governs: every tab in front of you opens one step higher (sent again each event until a page draws it), and no site's own drift brings a rung. An answer on any tab, or a rest away from every watched site (`owedNow`, the signals' rest rule, measured from before the change by `forgetRested`), clears it
- `shown == drawn by a page`: the page script replies to a cue `drawn`, `declined` (busy with a card it won't cut into) or not ready (no page script yet, or its look couldn't load). A reply later than 10 seconds is taken as declined, so the rung isn't sent again each minute. Only a drawn rung is `up`, counted in the tally, or moves the words on; a rung no page was ready for goes back out of the site's rung memory (`onRungMissed`), so it comes again when the page can draw it, and a declined one stays remembered, as before
