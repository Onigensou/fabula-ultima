# snapshot-runner — the Snapshot Runner: fast, serverless, throwaway test runs

**Purpose:** the fast workhorse. Each run boots a snapshot of the world (read from disk),
runs a test with the real engine and throws the run away. No server, no world launch,
nothing saved. Trusted only where the **Staging World** (`tools/staging-world`, the
real-server referee) has confirmed it. Named the "Battle Sandbox" until 2026-11-03.

The runner runs the **real** Foundry client, CSB and our module in a browser page.
The only fake is the **server**: `www/fake-io.js` replaces the socket.io client and
answers what the server would (world data, templates, document writes, file browse).
The world data comes from a snapshot file, so there is no world, no LevelDB and no
server process. A tiny static file server (`bin/server.mjs`, :30101) serves Foundry's
own client files and our `Data/` tree.

Why the server and not Foundry: the battle code calls Foundry hundreds of times, and
its numbers come from CSB's formula engine. Faking those would mean testing the fakes.
The server, by contrast, speaks a small protocol (about 8 socket events matter).

## Playtest kit (2026-12-21): coverage, regression specs, multi-client

Built after a bug sort (88 bugs, 11-10..12-21; ~80% were found at the table). The bugs that
escaped share a few shapes:
- the wrong client;
- a silent no-op (a row is declared, checked, and never passes);
- timing at turn and round boundaries;
- state not reset.

The kit targets those shapes. Use the `feature-test-matrix` skill to decide which part to run.

| part | what | run |
|---|---|---|
| **Playtest probe** (module, `battle-director/playtest-probe*.js`) | Off by default; inert taps in the engine. Records every reaction scan, filter refusal, fire, pattern-row result and resource-ledger line. Warns on known silent no-op shapes: `ledger-gap` (a resource moved with no ledger event), `round-reads-core-combat`, `unknown-condition`, `fire-no-ref`, `state-after-stop`. | `FUCompanion.api.test.probe.start()` … `.report()` / `.text()`; or the client setting **Dev: playtest probe** (arms at every battle start, toasts warnings at the end) |
| **Coverage check** (`checks/coverage.js`, `bin/coverage-text.mjs`) | N seeded sim fights with the probe on. Lists every reaction row and pattern row that never fired, and why. Verdicts: dropped-silently, filtered-out (with the filter), always-refused (with the reason), never-triggered, offered-unused, inactive (gear not in play, hidden), fired. Pattern verdicts: never-passed, passed-never-picked, used. | `run.mjs --snapshot snap-x --eval checks/coverage.js --param 'enemies=["Name"]' --param fights=3 --dump results/cov.json`, then `node bin/coverage-text.mjs results/cov.json` (exit 1 on warnings) |
| **Spec runner** (`bin/spec.mjs`, `specs/`) | The regression suite: one spec per bug that must stay fixed (see "Specs" below). `open: "<note>"` marks a known, unfixed bug: its FAIL shows as OPEN and does not turn the suite red, and a PASS tells you to remove the flag. | `node tools/snapshot-runner/bin/spec.mjs tools/snapshot-runner/specs`; from a worktree add `--runner-root <Data>/tools/snapshot-runner --code <branch>` |
| **Multi-client census** (`fvtt-playwright/lib/surface-census.js`, `scripts/multiclient-check.mjs`) | Staging World only. GM + real player (+ spectator) clients. Records every window, dialog, overlay, menu or notification that opens on each client, and prints a who-saw-what matrix. Warns on `gm-only-decision` (a decision about a connected player's PC that opened only on the GM) and `silent-wait` (the GM decides for 3 s+ while players see nothing). | `FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node scripts/multiclient-check.mjs --players A,B --scenario <file> `; `--self-test` proves both rules fire |

First run (Fafnir, 7 rounds, seed 1) found both open Fafnir bugs with no hints:
- the round-0 warning on Ruinous Breath;
- MP ledger gaps, which explain why Storm Calm and Summon Elemental Drake never passed in 135 evaluations.

It also found new candidates: item IP spends and some HP recoveries never reach the ledger.

## Pilot result (2026-11-02): compute stage, whole Regression Bench

| | real engine (live world) | runner |
|---|---|---|
| skills fingerprinted | 487 | 487 |
| identical fingerprints | — | **487 / 487** |
| ok / damage / heal / rolled / hits / total damage | 434 / 81 / 16 / 93 / 121 / 2835 | same |

Negative controls (the comparison must be able to fail):
- `--control affinity` (dummy made vulnerable to everything, written through the stand-in
  server; CSB re-derived it live) → **69 diffs**, e.g. Descabello 55 → 110.
- `--control dice` (forced roll 1/1) → **93 diffs**: exactly the 93 rolling skills.
- items pruned to the 1,275 that anything references (`--profile lean`) → still 487/487.

Boot to `game.ready` (fresh headless browser, software GL): ~22–33 s for the 70-actor
bench (53 MB), **~14 s** for a one-scene battle (`--profile battle`, 49 actors). It costs
what the same data costs in Foundry: the gain is no server and no world, not raw speed.

The runner reproduces the real world's own boot errors too, e.g. "Failed data
preparation for Actor.… reading 'warn'" (a pre-existing bug, logged by the real boot).

## No world launch (2026-11-03)

The world data is read **straight from the LevelDB on disk** (`bin/read-world.mjs`, ~3 s,
from a temp copy, so the live world's files are never opened). The /game page is generated
from the package manifests with the server's own ordering rule. Proven against a capture of
the running world: every document identical (order included), the page's 731 tags identical,
and the referee **487 / 487** on a snapshot built from disk.

Server rules the reader reproduces (each one was a real diff against the capture):
- documents come in **name order** (code units, stable), messages by timestamp, users GMs
  first; journal / macros / settings in key order. Order is observable (`getName` returns
  the first of two same-named docs).
- an embedded doc its parent does **not list** is not part of the document (6 such scene
  tokens/tiles and a hand-written item effect exist as bare keys today). Note: world-export
  DOES include those, so its JSON can show content the game never loads.
- package paths: package folder first, then core `public/scripts` (a module's
  `greensock/...` resolves to core's copy); `./` dropped; `"library": "false"` is false;
  modules for another game system are not listed at all.

Only properties of the Foundry INSTALL come from a one-time capture (`shell/`: release,
data model, page skeleton, pack indexes). Refresh after a Foundry/system upgrade:
`capture.mjs` then `read-world.mjs --init-shell`.

## Code A/B (no world)

`--code <gitref>` makes the server serve OUR module as it was at that commit (extracted
once per commit into `code/<sha>/`; the page's tags follow that commit's manifest). So a
code change is checked runner-against-runner:

```
node ../snapshot-runner/bin/run.mjs --code HEAD --collect ../snapshot-runner/results/fp-head.json   # before
node ../snapshot-runner/bin/run.mjs --compare ../snapshot-runner/results/fp-head.json               # after (working tree)
```

## Small staged battles (`--profile duel`)

`"place"` copies tokens from another scene onto a kept scene (positions laid out fresh),
so a profile can stage exactly one fight. `runner.duel.json`: the party vs the bench dummy
on Training Ground, items cut to the referenced ones: **47 actors, 31.5 MB, ready in ~10 s**.
Its 66 party fingerprints are identical to the real engine's (capture/oracle.json); the
dice control turns 14 of them red.

## Setup on a new machine (once)

The code, `shell/` and the referees (`capture/oracle*.json`) are in the repo; every snapshot,
capture and result is generated locally and stays out of git.

```
cd tools/safe-edit && npm install                 # classic-level: reading the world's LevelDB
cd tools/fvtt-playwright && npm install && npx playwright install chromium
copy config.local.example.json config.local.json  # set password, foundryExe, dataPath
```

The runner finds Foundry's client files from `foundryExe` in that file (or `FVTT_APP`, the
`resources/app` folder). `shell/` was captured on Foundry 12.343 with this module list; after a
Foundry or system upgrade re-capture it (`capture.mjs` on a running world, then
`read-world.mjs --init-shell`). Check the setup: build the `duel` snapshot and run the
simulate referee (README section "RESOLVE stage"); it must say 66 / 66.

## Commands

Run from `tools/fvtt-playwright` (Playwright resolves from there).

```
# 1. (once per Foundry install) capture from a running real world: the /game page, the raw
#    payload and the referee fingerprints. Read-only on the world. Then init the shell.
node ../snapshot-runner/bin/capture.mjs [--scene "Regression Bench"] [--dummy "Test Target Enemy"] [--no-oracle]
node ../snapshot-runner/bin/read-world.mjs --init-shell

# 2. cut the snapshot (no game needed; reads the world from disk first).
#    Profiles layer runner.<name>.json over runner.config.json.
node ../snapshot-runner/bin/build-snapshot.mjs [--profile battle|lean|duel] [--source disk|capture]

# 3. boot the runner (starts/stops its own server) …
node ../snapshot-runner/bin/run.mjs                       # boot report -> run-report.json
node ../snapshot-runner/bin/run.mjs --compare             # + collector, diff vs capture/oracle.json -> compare.json
node ../snapshot-runner/bin/run.mjs --collect <f> | --compare <f> | --code <gitref>   # A/B of code
node ../snapshot-runner/bin/run.mjs --compare --control affinity|dice   # negative controls
node ../snapshot-runner/bin/run.mjs --eval some-code.js   # run code in the booted page
node ../snapshot-runner/bin/server.mjs                    # just the server; open http://localhost:30101/game
```

## What the stand-in server does (www/fake-io.js)

| event | answer |
|---|---|
| `session` | pushed on connect: session + the captured user id (GM II) |
| `world` | `snapshot/world.json` |
| `template` | the file over HTTP |
| `time` / `getWorldStatus` | now / true |
| `modifyDocument` | create (assigns ids), update, delete echoed back like the server; `get` returns `[]` and is **logged** |
| `manageFiles` | browse lists the real directory; uploads go to `runtime/` only |
| everything else | logged in `window.__runner.unknown` (module broadcasts are dropped: nobody else is connected) |

Gaps are recorded, never silently answered: read `run-report.json` → `state.runner`.
Known: compendium reads (`modifyDocument.get`) return nothing (one so far, a token-mold
table); writes are not validated the way the server validates them; there is no second
client, so player-routed prompts and socket broadcasts are untested here.

## Checks (checks/, run with `run.mjs --eval <file> [--dump <out.json>]`)

- `derived-dump.js` — every document's CSB-derived data + 21 rendered sheets. Diff two
  dumps (e.g. a setting off vs on). **Runner only**: rendering a sheet writes to the document.
- `write-cost.js` — median ms of an HP update on each party member (what a battle pays per write).
- `template-edit.js` — a template layout edit must reach an instance after `reloadTemplate`.
- `aem-registry.js` — the Active Effect registry as built at startup + refresh time (A/B it).
- `fx-leak.js` — memory-leak check for animations. Plays workloads (`anim` = party skill animation
  scripts, `hud` = HUD curtain hold, `battle` = a sim battle, `scene` = canvas redraw) several times
  and fails on any counter that rises on every repeat after the warm-up: GPU textures, PIXI cache
  entries, videos still holding media, pending frames/timers, ticker listeners, DOM, heap after a
  forced GC. Attribution per workload: `kept` (cached per-use textures never freed), `gpuKept` (GPU
  textures added since the warm-up, drawn vs idle, with the creating line), `domKept` (DOM growth by
  container; chat is excluded, it is content), `heapSites` (allocation sites of the heap still alive,
  V8 sampling profiler). The heap is a SOFT signal (`notes`, never fails the check): in the runner it
  also holds the fake server's database (`runner/fake-io.js`, ~2 MB per battle of written documents).
  Needs `--canvas low` (textures reach the GPU only when something renders); `--code HEAD` A/Bs a fix.
  `run.mjs` exposes `window.__runnerGC()` (CDP GC + heap) for it. Build once with
  `build-snapshot --profile leak --snapshot snap-leak` (every actor, so enemies can cast too).
  `__FX_LEAK_OPTS.casters`: `party` (default), `enemies`, `all`, or actor names; `skills` picks by name.
  `tour` workload (build `--profile tour --snapshot snap-tour`): visits the 8 scenes real sessions use most
  and comes back, one repeat per tour. For heap growth: `__FX_LEAK_OPTS.snapshotAt: [2, 5]` writes full heap
  snapshots (`window.__runnerHeapSnapshot`, ~1 GB each), then `node --max-old-space-size=14000
  bin/heap-diff.mjs <a> <b>` (what grew, biggest strings) and `bin/heap-retainers.mjs <file> "<string prefix>"`
  (who holds it). ⚠ The runner's DevTools/CDP console keeps every logged error object alive: a heap that
  grows by logged errors is the harness, not the game (2026-11-12).
  **Runs by itself** on a machine that wires it: `hooks/fx-leak-hook.js` (local, gitignored, like
  `.claude/settings.json` that wires it) marks any edit to
  animation code (anim-studio, pseudo-animation, sprite-shadow, soul-fx, sealing-crystal, battler-pose,
  status-cues, hud-curtain, map-ambience …) and, at the end of that turn, runs the anim workload (4 party
  + 4 enemy animations) and the hud workload (~90 s, port 30104), after the skill-regression gate's process has finished. Leaks come back as a
  Stop-hook message. `FX_LEAK_HOOK=0` turns it off; the battle workload stays manual.

`--world-setting ns.key=<json>` overrides a world setting for one boot (A/B a kill switch).
`bin/profile-boot.mjs <out>` profiles a runner load (phase marks + CPU profile);
`RUNNER_SETTINGS='{...}'` and `NO_CPU=1` for repeated A/B loads.

## Rules

- The world is renamed `snapshot-runner`, so anything the code writes under
  `worlds/<id>/` lands in `runtime/`, never in the real world folder.
- `capture/` holds a full copy of the world payload (130 MB): local only. Only the referees
  (`capture/oracle*.json`) and the code ship; see "Setup on a new machine".
- Fidelity is whatever the referee says it is. Before trusting a new kind of test here,
  capture the real engine's answer for it and diff.

## Sharing the tool: `--snapshot <dir>` + `--port <n>`

`snapshot/` and :30101 are one slot. Two sessions that each `build-snapshot` swap each
other's world mid-run. `build-snapshot --snapshot <dir>` writes elsewhere, and
`run.mjs --snapshot <dir> --port <n>` serves it. Reports (run-report, compare*, results-*)
then go to that dir. The server's `/api/status` names its snapshot, and `run.mjs` refuses a
server that serves a different one. With no flags, everything works as before.

## PC load guard: polite / turbo (2026-12-05)

The old "one headless client at a time" rule was never enforced, and on 12-05 five runs from
three sessions held 10 GB and pinned all 16 threads (the desktop crawled). `run.mjs` can now
enforce it (`lib/slots.mjs`). **Opt-in, per machine:** with no `~/.fu-runner/limits.json` the
runner behaves exactly as before (no cap, normal priority, no extra output). Run
`turbo.mjs off` once to opt a machine in.

- **polite** (opted-in machines): at most **3** runs at once machine-wide (worktrees included); a 4th
  waits for a free slot and says so every 30 s. Every run (node, server, headless Chrome) runs
  at **below-normal priority**, so the desktop and the real game come first.
- **turbo**: no cap, normal priority, for the rare "everything at once, PC be damned" batch.

```
node tools/snapshot-runner/bin/turbo.mjs          # mode + busy slots
node tools/snapshot-runner/bin/turbo.mjs on|off   # switch for every session
node tools/snapshot-runner/bin/turbo.mjs max 2    # change the polite cap
run.mjs ... --turbo                               # one run only
```

Slots and the switch live in `~/.fu-runner/` (slot-N.lock = owner pid; a dead pid's lock is
taken over, so a crashed run never jams the queue). `--canvas full` draws the board on the CPU:
use it only for a visual check, never for a logic run.

## RESOLVE stage (simulate) — refereed by the Staging World (2026-11-03)

`run.mjs --mode simulate` runs the collector's simulate mode: COMPUTE, then RESOLVE with
every Actor / Item / AE write captured and nothing committed. Fingerprints add `writes`
(prop patches, AEs applied / removed) and `cardHtml`.

The referee is `bin/referee-staging.mjs`. It runs the same collector on the **Staging World**
(`tools/staging-world`, a real Foundry server on a disposable copy of the live world, :30001),
so the live world is never launched. It stages the same fight the `duel` profile stages
(linked tokens of the party + Test Target Enemy on Training Ground).

```
node ../staging-world/bin/staging-world.mjs build && node ../staging-world/bin/staging-world.mjs start
node ../snapshot-runner/bin/referee-staging.mjs --mode simulate --seed 1 --out ../snapshot-runner/capture/oracle-simulate-duel.json
node ../staging-world/bin/staging-world.mjs stop
node ../snapshot-runner/bin/build-snapshot.mjs --profile duel --snapshot snap-x
node ../snapshot-runner/bin/run.mjs --snapshot snap-x --port 30102 --mode simulate --seed 1 --compare ../snapshot-runner/capture/oracle-simulate-duel.json
```

| | result |
|---|---|
| runner vs real engine, `--seed 1` | **66 / 66 identical** (writes + card HTML included) |
| without `--seed` | 65 / 66: Draconic Roar picks its debuff from an `ae_name_pool` with Math.random, which forced dice do not pin; it flips between runs of the real engine too |
| `--control hp` (dummy at half HP) | 14 diffs, **only** in `writes` (13) / `cardHtml` (5): the RESOLVE-only part goes red while COMPUTE stays green |
| `--control dice` | 12 diffs (`roll`, `perTarget`, `cardHtml`, `writes`): the 12 rolling skills |

~5 min for the 66 duel skills: RESOLVE costs about as much here as in the lab.
Re-capture the referee after the engine or the world changes (`labBuiltAt` / `engineVersion`
are stamped in the file).

## skill-regression on the runner (game closed)

`node tools/skill-regression/bin/skill-regression.js check --runner` uses the `regression`
profile (every actor, Training Ground) and `run.mjs --bench`, which builds the Regression Bench
in the page with skill-regression's own `build-bench.js`. It checks the whole catalog in ~40 s:
**487 / 487** against `goldens/skills.json` and against `capture/oracle.json`. The Stop-hook gate
runs it automatically when Foundry is closed. See the skill-regression README, "Game CLOSED".

## Fixes the new test kinds found in the stand-in server

- **The token's ActorDelta id.** The server mints the ids of embedded docs that arrive without one,
  the ActorDelta above all (it exists server-side even for a linked token). fake-io echoed them
  with a null id, so every write to a *runtime-created* unlinked token's synthetic actor went to
  "…Token.X.ActorDelta." and failed with "reading 'createDocument'". In a sim battle the Hellhound
  never got Provoked or Element Gorge. Repro: `checks/unlinked-ae.js`. Snapshot tokens and
  `place`d tokens were never affected.
- **Ids no longer come from Math.random.** The real server mints ids on its side, and drawing from
  the page's Math.random shifted a seeded run's random stream on every document create.
- **Persistent summons are kept.** They point AT their owner
  (`flags.<ns>.summonOwnerActorUuid`), so the id closure never reached them. Blanche's King
  Gorger was missing from every profile.

## Whole battles (sim runner) — refereed by the Staging World (2026-11-03)

`checks/sim-battle.js` plays a whole hands-free battle with the sim runner
(`sim.testSkill`: Blanche, Provoke, vs Hellhound, 3 rounds; King Gorger joins as her
persistent summon). It records four streams by name: actions (`fu-director-action`),
HP / MP / IP writes, AE adds and AE removes. The same file runs in the runner
(`run.mjs --eval`) and on the Staging World (`referee-staging.mjs --eval`), and
`bin/compare-battle.mjs <ref> <run>` diffs them. Profile: `battle`.

```
node ../snapshot-runner/bin/build-snapshot.mjs --profile battle --snapshot snap-b
node ../snapshot-runner/bin/run.mjs --snapshot snap-b --port 30102 --eval ../snapshot-runner/checks/sim-battle.js --dump ../snapshot-runner/results/sim-battle-sbx.json
node ../snapshot-runner/bin/referee-staging.mjs --eval ../snapshot-runner/checks/sim-battle.js --out ../snapshot-runner/capture/oracle-sim-battle.json   # lab started
node ../snapshot-runner/bin/compare-battle.mjs ../snapshot-runner/capture/oracle-sim-battle.json ../snapshot-runner/results/sim-battle-sbx.json
```

**Result: the same battle.** Outcome, rounds, all 10 actions, all 13 resource writes and all 12 AE
adds are identical. The 11 AE removes are the same events in another order (≈): the
end-of-battle sweep deletes concurrently. ~9 min per side.

**How it became reproducible:** `seed` (default 1) pins the battle's randomness, and that took
more than seeding Math.random:
- **Visual code draws from Math.random too:** pseudo-animation scripts (eval'd, so their frames
  are `<anonymous>`), the theme, Sequencer, damage numbers, pixi, and the **3D stage (three.js)**,
  which the lab's client rendered and the runner's did not (156 draws in one battle). Those
  draws are timing-driven, so they get their own unseeded stream. Only the engine's draws
  (weightedPick, enemy-autopilot, initiative, apply_ae pools, chance rows, the sim's forced
  dice) use the seeded one. `traceDraws: true` logs every draw with its caller. In the matched
  run, all 97 engine draws came in the same order on both sides.
- **The Field reseeds its scene effects at `ready`.** On the real server that landed inside the
  battle window, so the check waits for it to settle first.

**Control:** the runner with `seed: 2` against the seed-1 referee (see below).

Order of the fixes that got it there: King Gorger missing (snapshot), no AEs on the
Hellhound (ActorDelta id), fake-io drawing ids from Math.random, visual draws in the
seeded stream, and the Field reseed race. Each one showed up as a battle that went
differently from the lab's.

## Balance batches: Sealed Cavern (`--profile nox`, 2026-11-20)

`checks/nox-fight.js` plays one Nox Legion fight (sim.run, Soul Tithe, Valley_Battlemap004) and returns
the outcome, rounds and PC-only HP; `bin/nox-batch.mjs` runs the 13 Sealed Cavern groups on a warm runner.

```
node ../snapshot-runner/bin/build-snapshot.mjs --profile nox --snapshot snap-nox
RUNNER_CODE=<branch> FVTT_GPU=true node ../snapshot-runner/bin/warm.mjs start --snapshot snap-nox --profile nox --port 30111 --fast
node ../snapshot-runner/bin/nox-batch.mjs --port 30111 --runs 2 [--rows 2,6,9] [--tag X]
```

- **GPU on, and the only drawing client.** In software GL a Valley fight did not finish round 1 in
  300 s (main thread pegged, script only ~20 s of it); on the GPU a whole fight takes ~35-45 s. The
  TDR warning in fvtt-playwright/lib/foundry.js still applies: close other Foundry clients first.
- `RUNNER_CODE=<branch>` serves the module from that git ref, so a branch's data migration applies
  inside the runner's world. The live world is never touched.
- The check skips director presentations and turns Battle depth off (both presentation only).

## Next steps (not built)

- Referee `--full` / the `wide` golden on the runner.
- The skill-regression **simulate** golden on the runner (`check --runner --mode simulate`
  works mechanically; the bench-scale simulate referee has not been captured).

Control result (2026-11-03): the runner with `seed: 2` against the seed-1 referee → **red**,
3 problems. The 10 actions came out the same, but damage differs (Hellhound HP 76 vs 82),
Element Gorge rolled Ice instead of Earth, and there was one AE add / remove more.
So a different random stream plays a visibly different battle, and the comparison sees it.

## Drawing is the cost: `--canvas full|low|off` (2026-11-03)

A headless client draws with software GL, and on every test kind that, not the engine, was
nearly all of the wall time. `bin/canvas-mode.mjs` is used by `run.mjs` and `referee-staging.mjs`.
`off` is the default (as for every headless harness client, see `fvtt-playwright/lib/foundry.js` useCanvasMode); screenshots and PIXI extract still draw for real.

| test | full | low (0.25 res) | off (no drawing) |
|---|---|---|---|
| seeded 3-round sim battle | 641 s | 152–162 s | **32 s** |
| simulate, 66 duel skills (collector) | ~316 s | — | **38 s** (30 s of it is one interactive-skill timeout) |
| compute, 487 bench skills (collector) | 17 s | — | **6.5 s** (whole `check --runner` 35 s; boot ~20 s of it) |

- `off` keeps the PIXI ticker, so animations and the presentation clock still advance, and
  makes `renderer.render` a no-op.
- Simulate stays 66/66 identical to the referee at `off`.
- The battle at `off` matched in actions, resource writes and AE adds. It had ONE extra AE
  remove: Blanche's Counter Pass, an engine race fixed on 2026-11-03 (see "Time warp" below).
- Profile any battle: `checks/sim-battle-profile.js` gives time per FSM state, render ms,
  CSB `prepareData` ms, long tasks and event-loop lag.
- What is left is boot (~10–20 s per run), which is why a warm runner is the next lever.

## Time warp, viewport and `--fast` (2026-11-03)

Once the canvas stops drawing, what is left is waiting on timers, and painting the HTML UI in
software. Measured on the seeded 3-round battle; every run below was compared with the Staging
World's recording.

| run | wall | main-thread busy | vs referee |
|---|---|---|---|
| `--canvas off` | 31–33 s | 26 s | same battle except the Counter Pass race (below) |
| + `--time-warp 20` (timers ×20) | 23 s | 23 s | **same battle** |
| + `--warp-clocks` | 23 s | — | **same battle** (no extra gain) |
| + `--viewport 800x450` | **17.7 s** | 15.4 s | **same battle** |
| + `--viewport 400x225` | 15.5 s | 12.8 s | the Counter Pass race again |

- `--fast` = `--canvas off --time-warp 20 --viewport 800x450`. A battle that took 641 s takes ~18 s.
- JS itself is only ~1.5–2 s of the busy time. The rest is mostly painting the HTML UI in software,
  which is why a smaller page helps.
- **The one difference ever seen was an engine race, not the runner. Fixed 2026-11-03.** The sim
  stopped an over-budget battle from outside, from a 400 ms poll, while round 4's round_start
  reactions were still running. Blanche's Counter Pass refresh then raced the end-of-battle AE sweep:
  a slow client applied it after the sweep (residue), a fast one before (swept). Two engine fixes:
  - `boot.stop()` now halts the FSM and lets its current step finish BEFORE the sweep
    (`Director.halt`; queued intents are dropped after a stop). Any outside stop gets this.
  - A sim's round budget now ends the battle INSIDE the FSM, at ROUND_START, before anything of the
    new round runs, so where the battle ends no longer depends on client speed.
  - Re-refereed: the Staging World at `--canvas full` (763 s, the slowest client) and the runner
    at `--fast` (17.7 s) now play the same battle, with no Counter Pass granted at all.
    `capture/oracle-sim-battle.json` is that new recording; the old one is `.pre-race-fix.json`.

## Warm runner: one page, many tests (2026-11-03)

`bin/warm.mjs` keeps ONE runner page open and takes requests, so a test stops paying the ~20 s
boot. Between tests the world goes back to how it was right after boot (`www/warm.js`):

- fake-io now records the id of every document the page writes. Before each test, only those
  documents (with everything embedded in them) are diffed against the baseline and put back. The
  changes go in as a server-pushed `modifyDocument`, as if another user had made them, so Foundry
  and the module react the way they would in play. It repeats while hooks keep writing.
- **Code change** on disk (our module) → the next test reloads the page first (~15–20 s). Only a
  newer mtime counts: Windows reports files the page merely read as changed.
- **World-data change** on disk → the next test first re-reads the world (~5 s) and pushes only
  the changed documents; what Foundry makes of them becomes their new baseline. Anything outside
  the document collections (modules, packs) reloads the page. `--no-auto-sync` turns this off.
- `verify` diffs EVERY document against the baseline (the reset's own check).

```
# one daemon per profile (leave it running; it is the one headless client)
node ../snapshot-runner/bin/build-snapshot.mjs --profile duel --snapshot snap-w
node ../snapshot-runner/bin/warm.mjs start --snapshot snap-w --port 30108 --profile duel --fast
#   regression profile: add --bench (the Regression Bench is built once, in the baseline)

node ../snapshot-runner/bin/warm.mjs collect --port 30108 --skills "Provoke" --caster Blanche
node ../snapshot-runner/bin/warm.mjs collect --port 30108 --mode simulate --seed 1 --compare ../snapshot-runner/capture/oracle-simulate-duel.json
node ../snapshot-runner/bin/warm.mjs battle  --port 30108 --dump out.json      # battle profile
node ../snapshot-runner/bin/warm.mjs eval <check.js> | sync | reset | verify | reload | status | stop
```

Requests are served one at a time on the runner port + 1000. `collect` takes run.mjs's collector
flags plus `--skills` (names, uuids or "Caster / Skill"; a filtered run is compared only on the
keys it ran). `battle --sim-opts '{"seed":2}'` sets the battle's options for that request only.

- The control port listens before the page starts, and every request waits for the boot, so a
  caller that finds the daemon starting waits instead of launching its own headless client.
- Between requests the page is **quiet**: PIXI tickers and CSS animations stopped
  (`__warm.quiet()` / `wake()`) and the page frozen through CDP. Idle went from ~75% of one
  core to ~15–30%; the page holds ~1.4 GB. `--no-freeze` keeps it live.
- `--idle-exit <min>` makes the daemon leave after that many unused minutes.
- skill-regression's `check --runner` (and so the Stop hook) uses a warm runner of its own
  on :30103 / :31103, started by its first cold check; see the skill-regression README.

Validated against the existing referees, all in ONE page each, with resets between:

| test | warm | before (run.mjs) | vs referee |
|---|---|---|---|
| one skill, compute | **~0.7 s** wall (7 ms in page) | ~35 s | identical |
| one skill, simulate | **~0.7 s** wall (6–18 ms in page) | ~35 s | identical |
| 66 duel skills, simulate | 4.3 s | 38 s + boot | **66 / 66**; dice control 12 red |
| 487 bench skills, compute | **~1.1 s** wall (0.3–0.4 s in page) | 35–40 s | **487 / 487** vs oracle and golden; dice control 93 red |
| seeded 3-round sim battle | 14–15 s + 0.2 s reset | ~35 s | same battle, 6 times in a row |
| boot / code-change reload | 15–32 s (bench included) | every run | — |

Controls that prove the reset and the push can fail: a seed-2 battle → red; Hellhound's HP pushed
to 50 as changed world data → red, then pushed back → the same battle again. `verify` after each
series: 0 documents differ.

Traps found while building it:
- `sim-battle.js` reads `globalThis.__SIM_OPTS`, which outlives a request in a warm page: a seed-2
  control turned the next default battle into seed 2. `battle` now always sets it.
- The baseline is a JSON copy, so a key whose value is `undefined` in `_source`
  (`User.passwordSalt`) is an absent key, not a difference.
- A test that views another scene must find the baseline already on it, or every reset flips
  the scene back and costs the next test a scene load (the bench daemon bases on the bench).
- `build-snapshot`'s `place` minted random token ids, so every rebuild looked like a changed
  scene. They are now derived from the actor id.

Not covered: in-memory module state that is not a document (registries, caches) is not reset. The
referee runs above are the evidence that it does not leak between these tests; a new test kind
should repeat that (run it twice in one page, then compare with a fresh run.mjs).

## Specs (test toolkit T2, 2026-11-22)

(`bin/spec.mjs` was described here but never committed; written 2026-12-21 to this contract, plus `open` and `--runner-root`. `specs/` is tracked.)

A test is a short spec using the `SC` helpers (lib/scenario/README.md), not a 300-line check.
`specs/<name>.spec.mjs` default-exports:

```js
export default {
  name: "example-soulflare",
  profile: "noxa",                         // snapshot = snap-<profile> (built on demand); or snapshot: "snap-x"
  flags: { canvas: "off", timeWarp: 20, viewport: "800x450", reloadAfterBoot: true, code: "<gitref>" },
  authors: ["soulflare"],                  // short names -> tools/fvtt-playwright/scripts/_author-nidhogg-<name>.mjs, or a path
  params: { arm: "M" },                    // globalThis.__SC_PARAMS (arm -> __ARM); the check receives it as `params`
  check: async (SC, params) => { ... },    // self-contained (serialised into the page); do NOT call SC.end()
  // or body: "async function body text using SC, params"
  control: { code: "HEAD", differs: ["row name"] },   // optional code A/B
};
```

- Run: `node tools/snapshot-runner/bin/spec.mjs <spec|dir> [--only name] [--code <ref>] [--warm] [--port n] [--no-control] [--flag k=v]`.
  `--flag k=v` (repeatable) overrides `spec.flags` for one invocation, e.g. `--flag reloadAfterBoot=false`.
- `authorWait: { <label>: { until: () => bool, retry: () => value, timeout } }` (optional): the wrapper calls `SC.author(label, undefined, {waitFor: until, retry})`
  before deciding the author is bad. nox-servant needs it (its emit can run before the boot migration declares `creature_stays_down`; area A).
- **Suite (T3):** `node tools/snapshot-runner/bin/spec.mjs tools/snapshot-runner/specs` = example-soulflare, sc-ai-pool (+ control @ HEAD), sc-barrier-servants. ~20 s per cold run.
  One spec = one cold `run.mjs`. A directory = the suite, serially (one test slot), summary at the end.
  `--warm` sends the built eval to a warm runner (`--port`, default 30103) instead; `reloadAfterBoot` then means `warm.mjs reload`.
- Output: a compact table (verdict, pass/fail/void, failing and void rows with evidence, leaks), JSON in
  `results/specs/<name>-<ts>.json`, exit 0 only when the verdict is PASS (and the control behaved).
- The wrapper runs, in order: `SC.author(label)` for each author (a bad emit skips the body), the check inside
  `SC.step`, then the single `SC.end()`.
- **Authors:** `run.mjs --author a,b` runs each script's `--emit` half and passes it to `buildEval`; each emit's preflight is
  read back into `run-report.json` (`authorResults`). A refused or thrown emit makes the verdict **VOID** with `authorBad[]`
  (unless a row already FAILed). Emits that publish on `globalThis` instead of `const __AUTHOR` are listed in `lib/authors.mjs` (`GLOBALS`).
- **Control:** `control: { code, differs }` re-runs the spec on that git ref (`--code`) and requires each named row
  to have a different status than in the main run. Rows missing from the main run count as not differing.
- **reloadAfterBoot / `run.mjs --reload-after-boot`:** boot, one page reload, then canvas mode / time warp, authors, check.
  For the CSB layout-cache trap: a column the boot sync declares is pruned by reloadTemplate until a reload.
- `run.mjs` also takes `--scenario`, `--param k=v` (repeatable) and `--params-file <json>` for hand-built evals.
- Not supported: `--author` on `warm.mjs` itself (spec.mjs builds the file for it), a reload inside a warm test other than `warm.mjs reload`.

### After a real F5 (Staging specs): `SC.resumeSim()` vs `SC.driveThroughPCs()`
- **`SC.resumeSim(config?)`** for logic-after-F5 tests. The F5 kills the in-page sim brain. Call it after the reload and BEFORE `SC.unpause()`. It re-arms the canonical `SimMode` (dice override, accept-passives, CheckRequester/OpportunitySystem shims) with `carry.__simConfig`, which `SC.startBattle` hands over from phase 0. Scripts are not re-applied. The battle then plays itself (no human prompts). Returns `{active, sameInstance, config}`. Teardown (`SC.cleanupSim`) always calls `SimMode.end()`.
- **`SC.driveThroughPCs()`** for "a human resumes" tests, and as the fallback for a prompt the director already opened before `resumeSim`. It clicks each prompt through the UI. It aborts after `stallAbortMs` (default 90 s) with the FSM state unchanged: reason `stall:<STATE>`, `stalled: true`, plus a final stall-dump row.


---

## From CLAUDE.md (moved 2026-12-13)

### Summary from CLAUDE.md

Each run boots a snapshot of the world read from disk, with the server faked, runs a test and throws the run away. Use it for skill logic, simulate, seeded sim battles, regression and code A/B (`--code <gitref>`). Pass `--canvas off` for logic-only tests: drawing in software was ~95% of a headless run (a battle went 641 s -> 32 s; `run.mjs --fast` ~18 s). It is trusted only where the Staging World has refereed it (`tools/staging-world/README.md`).

**Warm runner** (`tools/snapshot-runner/bin/warm.mjs`): one page stays open and takes test after test (one skill ~0.7 s, 487-skill compute ~1 s, seeded battle ~15 s); it resets the world between tests, pushes in world data changed on disk, and reloads itself after a module code edit. One-time setup on a new machine: "Setup on a new machine" in this README.
