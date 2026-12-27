# Playtest Console: plug-in contract (v1)

The console shell (lane PT-A) owns the panel, playtest mode and the safety
rules. Lanes PT-B (checkpoints, quick saves, rewind), PT-C (feedback,
dialogue history), PT-D (fast-forward, battle shortcuts) and PT-E (story
editor, travel, inspector) add their tools through `window.oni.Playtest`.
This contract is small on purpose; ask the integrator before relying on
anything not listed here.

## 1. Where it exists

The console exists only when **the game profile is `mistilteinn` AND the user
is a GM**. Anywhere else (Dragonslayer, any player client) there is no
`window.oni.Playtest`, no hook fires and no file is touched. So:

- Put ALL your console code inside the ready hook below. Never register a
  key binding, setting, socket handler or DOM of your own outside it.
- Never send console data to players (no socket broadcasts with payloads,
  no world settings, no chat messages). Your files go through `PT.files`.

```js
// Your lane's file (an esmodule listed in module.json, or a classic script).
function installMyLane(PT) {
  PT.registerSection({ id: "pt-e.switches", tab: "story", title: "Switches", order: 10, render: renderSwitches });
}
if (window.oni?.Playtest) installMyLane(window.oni.Playtest);   // hot reload
else Hooks.once("oniPlaytestReady", installMyLane);
```

Key bindings: Foundry only accepts them in the `init` hook, before the
console knows the user. If you truly need one, register it in `init` behind
the same gate the shell uses (`import { isAvailable, isGmEarly } from
"./playtest-core.js"` with `FU.GameProfile.id()`), mark it `restricted: true`,
and make its handler return `false` while `window.oni.Playtest` is missing.
Prefer a quick action instead.

## 2. Tabs, sections, home widgets, quick actions

Built-in tabs (ids): `play`, `travel`, `events`, `story`, `party`, `inspect`,
`feedback`. A tab with no sections shows a "Coming in PT-x" placeholder.
`play` is the home screen (status, mode, quick actions, current event,
restore points, then your sections and widgets, then recent changes).

Every `register*` call returns an `unregister()` function. Ids: lowercase
letters, digits, `.` `_` `-`; prefix them with your lane (`pt-b.…`).
Registering the same id again replaces the old entry.

```js
// A box on a tab. render(el, ctx) fills `el`; it may return a cleanup fn.
PT.registerSection({ id, tab, title?, order?, render(el, ctx) });

// A box on the home screen (Play tab), below the shell's own boxes.
PT.registerHomeWidget({ id, title?, order?, render(el, ctx) });

// A button in the home screen's Quick actions row.
PT.registerQuickAction({
  id, label, icon?, hint?, order?,
  mutates?,            // default TRUE: the shell runs it inside PT.mutate(label, …)
                       // and greys it out while playtest mode is off.
                       // Set false ONLY for actions that change no game state
                       // (record feedback, open a tab, read-only views).
  enabled?(ctx),       // return true, or a string saying why not (shown as tooltip)
  run(ctx),            // may be async; return { ok:false, error } to report a failure
});

// A whole new tab (rarely needed; prefer sections on the 7 built-in tabs).
PT.registerTab({ id, label, order? });   // built-ins use 10..70
```

`ctx` = `{ PT, refresh(), tab, isActive }`. Call `ctx.refresh()` after your own
data changes to redraw your box. The shell redraws lane boxes on tab switch,
mode change and registry change only, so your inputs keep focus. A render
that throws shows its error inside its own box and does not break the panel.

Style: the panel is plain and dark. Reuse its classes inside your box:
`pt-row` (+ `grow`), `pt-btn` (`primary`, `danger`), `pt-list`, `pt-muted`,
`pt-warn`, `pt-err`, `pt-actions`.

## 3. Safety: every state change goes through `mutate`

```js
const r = await PT.mutate("Set switch MS_FIRST_FOG on", async ({ label, point }) => {
  await window.oni.GameState.setSwitch("MS_FIRST_FOG", true);
  return { ok: true };            // optional; { ok:false, error } marks it failed
}, { source: "pt-e.switches" });
// r = { ok:true, result, point } | { ok:false, reason, error, point? }
```

`mutate` checks GM + profile, refuses while playtest mode is off
(`reason: "mode-off"`), takes a **recovery snapshot first** (the save
system's own `capture()`, written to the rolling ring `rp-0..rp-9`), refuses
to run `fn` if that snapshot fails (`"snapshot-failed"`), then runs `fn` and
logs the change. One operation at a time: a second call while one runs gets
`reason: "busy"` (not queued). A snapshot takes a few seconds (it is a whole
save), so batch related writes into ONE mutate.

Other reasons: `"unavailable"` (not a Mistilteinn GM), `"threw"` (fn threw;
the recovery point still exists), `"failed"` (fn returned `ok:false`).

Never write game state any other way from the console. Reads are free.

## 4. Snapshots and restore points (for PT-B)

```js
PT.capture()                        // → { ok, blob }  a save blob of NOW, in memory (no write)
PT.restoreBlob(blob, label)         // load a save-shaped blob; goes through mutate
PT.restorePoint(seq)                // rewind to a ring point; goes through mutate
PT.restoreOrigin()                  // back to the session as it was at "enter"; stays in playtest mode
PT.status()                         // { phase, active, busy, enteredAt, enteredBy, origin, points:[newest first], lastExit }
```

A blob is exactly a save-slot file (`{ version, savedAt, label, thumbnail,
data }`), so review saves (`fu-saves/review/*.json`, fetch them read-only)
can be passed to `restoreBlob` as checkpoints. Never write to `slot-1..3`,
`index.json` or `fu-saves/review/`.

## 5. Your own files

```js
await PT.files.write("checkpoints/registry.json", obj);   // fu-saves/playtest/<name>
const obj = await PT.files.read("checkpoints/registry.json");   // null when missing
```

Extension (PT-C, additive, v1 unchanged):

```js
await PT.files.write("feedback/2026-12-27_1530/N-001.json", obj);        // lane files may sit two sub-folders deep
await PT.files.writeImage("feedback/2026-12-27_1530/N-001-gm.webp", blob); // an image Blob (.webp/.png/.jpg only)
PT.files.pathOf("feedback/x/package.json")   // "worlds/<world>/fu-saves/playtest/feedback/x/package.json" (Data-relative)
```

`Core.safeFileName(name)` itself is unchanged (one sub-folder, `.json`);
`PT.files.*` passes `{ maxParts: 3 }` (and `{ binary: true }` for images).

Shared hook (PT-C): `event-eventRegistry.js` fires
`Hooks.callAll("oniPlaytestRow", { phase: "start" | "done", row, context, result })`
around every executed event row, ONLY while `window.oni.Playtest` exists
(Mistilteinn GM). Read-only: a listener must not change `row` or `result`.

Names: `.json`, at most one sub-folder (two through `PT.files`, see above), `[A-Za-z0-9._-]`. The shell's own
names (`state.json`, `origin.json`, `rp-N.json`) are refused. The folder is
gitignored (world `.gitignore`: `fu-saves/`). Keep your files bounded: reuse
fixed names (quick-1..3, PT-0001…), do not write one new file per click.
Use a sub-folder per lane (`checkpoints/`, `feedback/`, `quick/`).

## 6. Mode and log

```js
PT.isActive()                       // playtest mode on?
const off = PT.onModeChange(({ phase, active, prev }) => { … });   // also Hooks "oniPlaytestModeChange"
PT.log({ kind: "feedback", text: "PT-0042 dialogue pacing", data: { … } });   // last 100 kept, shown in "Recent changes"
PT.getLog(n)                        // newest last
PT.open(tab?) / PT.close() / PT.toggle(tab?) / PT.isOpen()
PT.enter() / PT.leave({ restore })  // the shell's own buttons use these; lanes normally don't
```

Phases: `off → entering → on → leaving → off`. Entering saves the origin
snapshot (`fu-saves/playtest/origin.json`); leaving offers "Restore original
session" (origin back, after a recovery point of the current state) or
"Keep current state". The mode survives reloads; a world loaded with the
mode on shows the badge and asks the primary GM to restore, keep testing, or
keep the state and end the playtest.

## 7. Versioning

`PT.version === 1`. Additive changes keep the number; anything that breaks a
call above bumps it and is announced to the lanes first.

## 8. PT-B extensions (additive, v1)

```js
// Load + follow-up in ONE mutate (one recovery point): checkpoint setup steps.
PT.restoreBlob(blob, label, { after: async ({ label, point, restored }) => ({ ok: true }) });
//   after() runs only when the load succeeded; { ok:false, error } fails the op.

// A restore point of NOW without changing anything (automatic points).
PT.markPoint(label, { reason: "auto-event" })   // → { ok, point } | { ok:false, reason: "mode-off"|"busy"|"snapshot-failed"|"unavailable" }

// Awaited callbacks before an event or a battle starts (only while playtest mode is on).
PT.registerBefore("event" | "battle", async (info) => { … })   // → unregister()
PT.before(kind, info)   // called by the engine hooks below; never throws; returns at once when the mode is off
```

Engine hooks that call `PT.before` (both: `const playtest = window.oni?.Playtest;
if (playtest?.before) { try { await playtest.before(…) } catch (_) {} }`, so a
client without the console does one property check and no await):

- `event-system/event-executeCore.js` `gmExecuteEventTile`, right after the run is
  claimed (`started = true`), before `markTileRunning` / `Flow.begin`:
  `before("event", { sceneId, sourceId, doc, data, preset })`
- `battle-director/director-boot.js` `start()`, after the main-GM forward, before
  `preflightCleanup`: `before("battle", { arg })`

A callback delays the event / battle start by what it awaits (PT-B: one
snapshot, ~2 s, only for major events and only in playtest mode). Keep them
short and never prompt the user from one.

PT-QA extensions (additive, v1):

- **Cancel a stale event start.** An `"event"` callback may return `false`;
  `PT.before("event", …)` then returns `false` and the engine hook refuses the
  start (`reason: "playtestStale"`, the asking client gets the usual refusal).
  Anything but an explicit `false` runs the event as before. Battles are never
  cancelled. The shell itself returns `false` for a start asked for while one of
  its loads runs (`restoreSave`), judged once the load is done: stale when the
  event's map is no longer the active scene (presets never). PT-B does the same
  after waiting out its own load. Why: a load ends the running event, and the
  walking client, standing in another eager step-in tile, asks for that one at
  once; started after the load it ran over the loaded state (PT-B cell 10).
- **Every shell load ends the running event / battle first** (`deps.stopActivity`:
  Flow.abort, ≤ 10 s, then the Battle Director stop): leave with restore,
  Rewind, Start over, `restoreBlob`. Leaving with "keep" changes nothing.

PT-B's own files: `checkpoints/<id>.json` (checkpoint saves), `quick/{quick,
named-1..3}.json` + `quick/index.json`, `rewind/journal.json`.

## 9. Engine hook points (PT-D extension)

The shared engine reads ONE object, `window.oni.PlaytestHooks`, at a few
places. PT-D (`pt-d/pt-d.js`) creates it, frozen, inside `oniPlaytestReady`,
so it exists only on a Mistilteinn GM client with the console. Anywhere else
it is `undefined` and every site below is skipped (same values, same objects,
no extra `await`); with the console loaded but playtest mode off (or speed
Normal) every function returns its input unchanged and `beforeRow` returns
`true` synchronously (`pt-d/pt-d-engine.test.mjs` runs the real
event-flow.js / event-client.js both ways).

| Site | Hook | Effect when paced |
|---|---|---|
| event-flow.js `wait()` | `waitMs(sourceId, ms) → ms` | timed waits count faster |
| event-flow.js `setActiveBubble()` | `onLine(sourceId, bubbleId)` | the GM completes / closes the line via `FU.DialogUI.control` |
| event-client.js `run()` | `clientData(kind, data) → data` | shorter `camera.pan` / `screen.effect` / `bgm.fade` for every client (a copy; the caller's object is untouched) |
| event-showText-execute.js, event-rows-float.js | `line({ speed, pace }) → { speed, pace }` | the line's typing speed goes out with it |
| event-executeCore.js row loop | `beforeRow(sourceId, row, def) → true \| Promise<boolean>` | holds before battle / scene change / sleep / credits; `false` = ended meanwhile |
| dp-random-battle.js `resolveLanding()` | `encountersOff() → boolean` | random rolls and travel danger miss; fixed battles still happen |
| time-system/field-monsters.js `tick()` | `encountersOff()` | field monsters stand still |

Other lanes: add a function to this object only through PT-D's installer
(one owner), and never read it from a player-reachable code path that
sends anything over a socket. `event-gmChip.js` also gained a read-only
`GmChip.isEndHidden(sourceId)` (the console's Emergency End respects a GM
pause that hides End).

## 10. PT-F extension: feedback saves (Console v2, PM B6; additive, v1)

PT-C's feedback note can carry a **restorable save** (`feedback/<session>/N-003-save.json`); without
one the note is **diagnostic only** (`item.snapshot: "restorable" | "diagnostic"`). A feedback save's
`blob.playtest` is stamped (v2, `feedback/feedback-load-core.js saveStamp`):
`{ kind: "feedback-save", v: 2, localId, session, savedAt, made: { worldId, worldVersion, engine,
content, foundry, system, profile, saveVersion }, cheats }`. Every note's `context.cheats`
(`readCheats`) lists what the console had changed since playtest mode began: event speed, skip,
encounters off, PT-D battle shortcuts (`source: "pt-d.battle"`), Emergency End (`"pt-d.end"`),
skips / fast-forwards (`pt-d.skip` / `pt-d.pace` log kinds), story edits (`source: "pt-e…"`),
loads (checkpoint / quick / rewind / `Load attached save`). Lanes that add new state-changing
tools: give your `mutate` a `source` so it is classified (anything else lands in "other").

Feedback tab section `pt-f.load` ("Load a note's save") loads one through `PT.restoreBlob`
(restore point first) after `compatCheck` (blockers refuse, warnings need a yes). GM-console
handle: `window.oni.PlaytestPtF = { listSessions, listNotes, inspect(ref), load(ref, { acceptWarnings,
enterIfOff }), askAndLoad(ref), current(), last() }`; `ref` = `{ session, localId }` or a string a
report names (`"<session>/N-003"`, a save path).
