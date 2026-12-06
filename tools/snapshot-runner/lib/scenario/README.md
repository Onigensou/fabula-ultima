# Scenario library (`SC`): in-page helpers for Snapshot Runner checks

Step T1 of the test toolkit (2026-11-22). The point is that a check becomes a short scenario, not
300-500 lines of copied scaffolding. The ten one-off checks this replaces are `nox-area-a/b1/b2/c1/c2`,
`ai-retry-b1/battle`, `nidhogg-soulflare/requiem` and `h2-outcome-hud`. Most of their failures were
**check** bugs: an inverted dice pin, a synthetic director that failed open, wrong ids, a full log
ring, setup in the wrong barrier, and asserts that read the state after cleanup. Each rule below
exists because of one of those.

| file | what |
|---|---|
| `sc-core.cjs` | PURE: ledger (pre / expect / control / VOID / verdict), comparison ops, dice orientation + face plans, log store, safeClone, mulberry32. Node `require()`s it; in the page it sets `globalThis.__SC_CORE`. |
| `sc-page.js` | IN-PAGE: builds `globalThis.SC` on top of the core. No imports at eval time; engine modules are loaded lazily through `SC.mod()`. |
| `index.mjs` | Node: `scenarioSource()` (the bundle as one string) and `buildEval({check, params, emits})` (the whole eval body). **This is the runner contract.** |
| `test/` | `node --test tools/snapshot-runner/lib/scenario/test/core.test.mjs tools/snapshot-runner/lib/scenario/test/page.test.mjs`. 19 tests: core rules, plus the page half in a fake vm page. The fake page proves the bookkeeping only, never an engine path. |
| `../../checks/_example-scenario.js` | Soulflare 3-target Burn + control, written with SC (superseded by `specs/example-soulflare.spec.mjs`, validated T3). |

## Runner contract (what T2 implements)

`run.mjs` / `warm.mjs` already evaluate a check as `` page.evaluate(`(async () => { ${code}\n})()`) ``,
and the check's `return` value is the result. T2 only changes how `code` is built:

```js
import { buildEval } from "../lib/scenario/index.mjs";
const code = buildEval({
  check: readFileSync(checkFile, "utf8"),
  params: { arm: "H", ... },              // -> globalThis.__SC_PARAMS, and globalThis.__ARM if arm is set
  emits: [                                // --author emits, in order
    { label: "soulflare", src: readFileSync(sfEmit, "utf8") },                                // `const __AUTHOR = ...` style
    { label: "nox", src: readFileSync(noxEmit, "utf8"), global: "__noxServantAuthor" },      // globalThis style
  ],
});
```

Order: library, then params, then **each emit in its own `{ }` block** (two emits that both declare
`const __AUTHOR` no longer collide), then the check. Each emit's value goes to
`SC._authored[label]`. An emit that throws stores `{error}` instead of killing the eval. The check
calls `await SC.author(label)` to turn that value into a precondition row.

The check ends with `return await SC.end();`. The result is JSON:
`{verdict, reason, pass, fail, void, skip, info, total, failed[], voided[], rows[{name, kind, status, path, section, t, message, evidence}], notes, timeline, fsm, endCalls, barriers, pins, logs, battle, wallS, runnerErrors}`.
The runner should print the verdict line plus the failed/voided names, exit non-zero on FAIL/VOID,
and leave the full JSON for `--dump`.

Warm runner: `globalThis.SC` outlives a request. On load, the library first runs the previous SC's
`_restoreAll()`, so seams a crashed eval left patched are undone.

## Verdict rules (sc-core `Ledger`)

- Row status is one of `pass | fail | void | skip | info`. Each row has `path`: `"real"` (the
  engine's own path), `"direct"` (the check called a handler or harness itself), `"mixed"`,
  `"pure"` or null.
- **`SC.pre` false → the pre row is VOID, and every later row in its section is VOID.** A pre
  with `needs` VOIDs only the rows that name it. A VOID row never counts as a pass. A pre that
  THROWS is a FAIL.
- Verdict: any fail → `FAIL`. Else any void → `VOID` (the setup did not reach the scenario). Else
  no pass at all → `FAIL` ("no assertions ran"). Else `PASS`.
- Ops refuse permissive reads. `undefined` actual or expected FAILS (pass `allowUndefined:true`
  when undefined really is the answer). Numeric ops refuse null / "" / booleans, because in JS
  `null < 5` is true.
- A control MUST differ from the armed value. If they are equal it is a FAIL ("control did not
  move"). With `expect`, the control must also equal the stated value.
- Duplicate names get a ` #2` suffix. Every row is kept.

## API

All helpers **throw `SC.SCError` with a reason** instead of returning undefined or 0. Wrap a call in
`SC.step(name, fn)` or `SC.section(name, fn)` to turn a throw into a FAIL row. Names are actor
names; the ` [SIM]` clone suffix is ignored. Engine modules load through `SC.mod(rel)` at the
canonical URL, with no cache-bust, so they are the same singletons the engine uses.

### Board (writes are DIRECT unless noted)
| helper | does | nature |
|---|---|---|
| `SC.director({required=true, allowLast=false})`, `SC.dc()`, `SC.state()`, `SC.turn()` | live director, dCombat, FSM state, current performer (free actions: `ctx.turnSnapshot`) | read. There is no silent `__fuDirector_lastInstance` fallback: it can be stale |
| `SC.combatant(name, {side})` | dCombat entry. Ambiguous or absent → throws with the list of names | read |
| `SC.actor(name, {base})` | in a battle, the combatant's **token actor** (unlinked Nidhogg: rows live there). Else the scene token's actor. Else the world actor. `base:true` = the world actor | read |
| `SC.token(name)`, `SC.item(actor, item, {base})` | token / the single item of that name (a duplicate throws) | read |
| `SC.party({guests, summons, objects})`, `SC.pcs()`, `SC.kindOf(c)` | party split into pc / guest / summon (`isPersistentSummon`, token `isSummon`/`isPhantasm`) / object | read |
| `SC.snap(name)` | {hp, max, mp, maxMp, zp, defeated, kind, effects} | read |
| `SC.setHp(name, v, {bypass=true})`, `SC.setMp`, `SC.setProp(name, prop, v)` | write + read back (throws on mismatch). `bypass:false` lets the Nox HP floor act (real) and returns what landed | direct |
| `SC.lossEvent(name, {amount, source})` | queues one HP-loss event through the real `fireResourceChangeTrigger` | direct call, real queue |
| `SC.settle(reason)`, `SC.sweep()` | real `settleInstance` / `sweepDefeat` (+ settle wait) | real handlers, called directly |
| `SC.fall(names, {events=1, amount, source, settle=true, bypass=false})` | HP 0 + loss events + one real settle (the area A recipe) | mixed |
| `SC.downSummons({guests=false})` | summons (and guests if asked) to 0 + sweep; throws if any still stands. **Summons count for the side wipe** (`countsForSideWipe`); without this, "last PC" asserts are vacuous | direct |
| `SC.servants(names)` | REAL conversion. Precondition: Soul Tithe offers `noxServant` and each PC has a stays-down reactor. Then `fall()`. Throws unless each is `isNoxServant` | mixed (write + event direct, conversion real) |
| `SC.flying(name)` | the library `Flying` AE (activeEffectContainer). Throws unless `targetIsFlying` | direct create of real library data |
| `SC.applyStatus(name, status)`, `SC.libraryEffect(name)` | a library AE by name or status id. Created AEs are deleted at `SC.end` (only the ids SC created) | direct |
| `SC.fragments(n or names, {amount=20, permanent=false})`, `SC.fragmentsOf(name)` | tear through the REAL `titheWound` handler. `permanent` sets the mark's `soulPermanent` flag (**direct**). The real permanent path is `SC.servants` | real handler + optional direct flag |
| `SC.core(pct or {hp})` | crystal core HP (boss-cycle `coreOf`), read back. Returns {hp, max, state}. Throws when there is no core | direct |

### Battle flow
| helper | does |
|---|---|
| `SC.atBarrier(label, fn, {caster, targets="enemy", force, once=true, repeat=false, when, optional})` | Parks the FSM inside `caster`'s DECLARE. A sim directive names `Park.SC<n>`, and `fromUuid` is wrapped so the real scripted-action path awaits `fn(ctx)`. ctx = {label, count, round, state, turn}. Return `null` (the brain plays), an Item, or an item name (a scripted action on the caster's token actor). Barriers of one caster run **in order** unless `when(ctx)` picks one. The setup runs **once** unless `repeat`. **Do the setup AND its asserts inside ONE barrier**: enemies DECLARE at round start and act later, so party turns ran between a DECLARE setup and the act (area A). Must be registered before `startBattle`. A barrier that never ran adds a VOID row at `SC.end` (unless `optional`). A throw in `fn` adds a FAIL row |
| `SC.startBattle({enemies:[names or {name, quantity}], conflictEvent, guests, maxRounds=6, scene, seed=11, skipAnimations=true, sim:{...}})` | `X.sim.run` with the barrier directives. Unpauses the world. Seeds `Math.random` and `CONFIG.Dice.randomUniform` (mulberry32; `seed:null` = off). Starts a 30 ms wall-clock poll: FSM trace, `dCombat.end()` capture (with stack), animation skip, pin scopes |
| `SC.endBattle()` | abort if still running, wait, then {finished, outcome, rounds, ...}. **Do not assert `outcome`** for held or boss endings: the sim's classify ignores the real end (C1/C2). Assert `SC.endCalls()` and the side-wipe logs |
| `SC.untilState(name or regex or [..], ms)`, `SC.nextActivation(performer, ms)` | wait on the recorded FSM trace (a state that flashes by between polls still counts). Throws on timeout |
| `SC.until(cond, ms, {label})`, `SC.sleep(ms)`, `SC.realSleep(ms)` | `until` timeouts are **wall clock** (`__timeWarp.real`). `sleep` is **game time** (warped like the engine: under `--time-warp 20`, `sleep(2000)` is 0.1 s). Use `sleep` for "let the engine settle" |
| `SC.endCalls()`, `SC.fsm()`, `SC.tl(k, info)`, `SC.timeline()`, `SC.on(hook, fn)` | evidence. Hooks are removed at `SC.end` |

### Dice + AI
| helper | does |
|---|---|
| `SC.forceDice(spec, {performer})` | REAL battle path. Patches `DiceTerm#randomFace` with an exact-face plan, so no orientation math is needed. `crit`: every die shows 6 (doubles ≥ 6 on any FU pair; max faces on d10+d8 are NOT doubles). `fumble`: 1+1. `hit`: [max, max-1], never doubles, **not a guaranteed hit** (the plan does not know DEF; for a sure hit use the directive `force:{hit:true}` in `atBarrier`, which reads DEF/MDEF live). `miss`: [2, 1], never a fumble. `values:[..]` cycled, clamped. `performer`: released once that performer's turn ends. While active it bypasses the sim's directive force queue. Returns {rolls, clamps, harness, release()} |
| background | Foundry V12: face = `ceil((1 - u) * faces)`. u = 0.95 is face 1 (H1b's "crit pin" was a fumble). `SC.lib.uForFace(face, faces)` / `faceForU` if you need the uniform |
| `SC.seed(n)` | mulberry32 on `Math.random` and `randomUniform` (restored at end) |
| `await SC.pinFirstPick(actor, action, {times=Inf, optional})` | wraps `ActionReaderCore.weightedPick`. When that performer is picking from a REAL action pool that holds `action` with weight > 0, the pick returns it. Otherwise it records a miss with the pool and falls through. It does not force an action that the pool (feasibility) dropped. Never applied → VOID row at end. The TURN_START pre-pick is also a pick, which is why the default is every pick in the window |
| `await SC.aiPool(actor, {activationIndex})` | the REAL ActionReader stages (performer → context → pattern → conditions → matchAndPick, `recordMemory:false`) against the **live** director combatant, with its memory attached. **Refuses without a live director**: a synthetic one leaves the survey unanswered and `buildAndPickTargets` fails OPEN. Uses a private `Math.random`, so the seeded stream is not consumed. Returns {pool[{name, weight}], chosen, candidates[{name, feasible, reasons, unavailable, costShort, cooldownBlocked}], memoryAttached, memoryHost, fallback} |
| `await SC.recordPicks({attribute, pin, limit})` | OBSERVER on `ActionReaderCore.weightedPick` (S6c): one row per pick `{t, round, kind: action|target, cur, curTok, pool["name:weight"], chosen, ...attribute(cur, d)}`. Never clones the engine's arguments and never throws into the call (the S6b `SC.stub` recorder cloned a Foundry Collection and broke every single-target pick). `pin(rec, list, getter)` may return one of `list` to force it (`rec.pinned`): this is how to pin ONE of several same-named fragments. `h.actions()` = action picks only. Restored at end |
| `SC.recordActs({every=30, attribute})` | wall-clock poll of `director.ctx.actionResult`: `{t, round, cur, curTok, performer, skill, targets[], hits[]}`. `cur` is `dCombat.current`, so a PC REACTION during a fragment's turn is listed under the fragment; use `performer`/`skill` to tell. `h.stop()`; stopped at end |
| `SC.memory(actor)` | the director combatant's `actionMemory` (cloned), e.g. `{lastActionName, usedRounds:{"wailing breath":1}}` (keys lower-cased). `null` when the field does not exist: **also on the working tree before that combatant's first stamp** (T3: null at Nidhogg's first DECLARE), and always on old code. Read it after a pick |

### Harness + controls
| helper | does |
|---|---|
| `await SC.simulate(skill, caster, targets, {force, preApply:[{on, data}], kind, liveCost=true, harness:{...}, autoPlace=true, expectRefusal, raw, allowDuringBattle})` | **DIRECT** (synthetic director). Places missing tokens on the canvas scene (removed at end). `skill_type` "Attack" → `runDirectorAttackSimulate` mode npc (the Skill path MISSES with an Attack item even with force hit). Anything else → `runDirectorSkillSimulate`. `force` uses the dice spec (crit/fumble/hit/miss) or `{values:[rA, rB]}`, and the harness's own expandForceSemantics applies it. **`hit` on several targets means EVERY target is hit** (T3): the harness's `hit` is the cheapest pair vs the LOWEST DEF/MDEF, so SC re-runs once with explicit faces sized to the HIGHEST row defense from the first pass's own roll (`forceResolved` in the result has both passes; `forceHitAll:false` keeps the harness semantic). The result also carries `roll` {rA, rB, dA, dB, total, isCrit, isFumble}. `ok:false` or `resolveError` throws unless `expectRefusal`. Returns {ok, kind, harness, ar{kind, skillType, skillName, damageType, isCheck, hitTokens}, rows[{target, hit, damage, rawDamage, affinity, defense}], aeCreatedOn{actorName: [aeNames]}, aeCreates, aeUpdates, aeDeletes, actorWrites, perActorWrites}. Names are ACTOR names ("Gigas (Reanimated)", not the token's "Gigas"). Never assert targeting or AI through simulate |
| `await SC.withSwap(doc, path, value, fn?)` | `doc.update({[path]: value})`, read back (throws if it did not take), run `fn`, restore in `finally` (an absent key is unset with `-=`), and add a `restore …` row that FAILs if the restore did not read back. Without `fn`, the swap is restored at `SC.end`. Swap the doc the engine reads: for an unlinked token, a base-actor item update reaches the token actor |
| `SC.stub(obj, key, impl, body?)` | replaces `obj[key]`. If both are functions, `impl(orig, ...args)` is called with `this`, and calls are recorded. With `body`: `await SC.stub(…, async (h) => {…})`, restored in finally. Without it, restored at end. Both forms add a `restore` row |
| `await SC.author(label, value?, {retry, waitFor})` | precondition row "emit ran ok, preflight clean" from `SC._authored[label]`. `waitFor` + `retry`: area A had to wait for the boot migration, then re-run the author |

### Assertions + logs
- `SC.pre(name, cond, evidence, {path})`, `SC.expect(name, actual, op, expected, {path, needs, tol, allowUndefined, evidence})`,
  `await SC.control(name, armed or fn, control or fn, {path, expect:{op, value}, needs})`, `SC.skip`, `SC.info`, `SC.pass`, `SC.fail`, `SC.note(k, v)`.
- Ops: `eq ne lt le gt ge approx between includes excludes in match truthy falsy defined absent lengthOf has`.
  Aliases: `=== == !== != < <= > >= ~ subset length`.
- `await SC.section(name, fn)`: a false `pre` inside VOIDs the section's later rows, and a throw is a FAIL row.
  Each barrier runs as its own section. `await SC.step(name, fn)` turns a throw into a FAIL row.
- `SC.captureLogs()` = the default channels `errors` + `ai` (`SC.DEFAULT_LOG_CHANNELS`); `SC.captureLogs({name: /rx/})` or a mix `["ai", {mine: /x/}]`; returns `{names, lines(n), all()}`. Every run also records `_errors` (swallowed engine errors: "Unexpected error", "threw", TypeError) in `logs.channels._errors`.
- Crisis is a STATUS (`SC.applyStatus(name, "Crisis")`): HP at half alone is not Crisis for `HAS_STATUS_CRISIS`, and a heal removes it again before a later pick.
- `SC.simulate` rows carry `crit` and `mods` = the engine's own `damageModParts` (target DR is named after the GRANTING skill, e.g. "Defensive Mastery" for `damage_receiving_mod_all`): the damage oracle is `HR + N + sum(mods)`.
- `SC.log.capture(channel, /rx/, {limit=Infinity})`: register channels **before** the battle. A
  channel keeps its own lines while the 60-line context ring rolls (lesson: the ring was full of
  earlier falls when the event came). Also `SC.log.lines(ch)`, `ring()`, `snapshot(label)` (copy
  the ring NOW, e.g. inside a hook at the moment of interest), `mark()`, `since(mark, rx)`, `bd(fromIdx)` (`__bdLog`).
- `await SC.end()`: endBattle, then restorers in LIFO order (swaps, stubs, pins, seed, fromUuid,
  placed tokens, created AEs, hooks, console). It adds VOID rows for barriers never reached and
  pins never applied, then **compares the seams against their state at load** (fromUuid,
  Math.random, randomUniform, DiceTerm#randomFace, ONI.CheckRequester and its request). A leak is
  forced back and listed in `notes.leaks`. Requiem run 4 found the sim's silent CheckRequester
  shim left installed after an abort. A leak is evidence, not a FAIL. Returns `SC.result()`.

## Lessons baked in (source)
| lesson | where it lives |
|---|---|
| Foundry face = ceil((1-u)·faces); 0.95 = face 1 (H1b) | `forceDice` patches faces, `uForFace` tested for d4-d20 |
| max faces on unequal dice are not doubles | crit plan = 6 on every die |
| synthetic director → survey unanswered → fails open (Soulflare G) | `aiPool` refuses; `simulate` refuses during a battle and is tagged direct |
| setup in DECLARE, act later (area A) | one barrier = setup + asserts, run once (the null return leaves the directive unspent) |
| summons count for the side wipe (area A Part 2) | `downSummons` + `party()` kinds |
| ring buffer already full (area A) | per-channel unlimited log capture + `snapshot` |
| control swaps must be restored and the restore asserted (Soulflare/Requiem) | `withSwap` / `stub` restore rows; `end` seam check |
| token name ≠ actor name (Requiem "Gigas") | lookups accept either; results use actor names |
| asserts computed after cleanup (H2) | `end` returns the ledger as it was; take evidence inside the barrier or hook |
| emits collide (`const __AUTHOR`), author before migration (area A) | `buildEval` blocks; `SC.author` waitFor/retry |
| sim outcome is wrong for held endings (C1/C2) | `endBattle` caveat; `endCalls()` capture |
| warped `sleep` vs real timeouts (C2) | `sleep` = game, `until` = wall |
| a probe consumes the seeded RNG | `aiPool` uses a private Math.random |

## Validated on the runner (T3, 2026-11-22, snap-noxa)
See tools/handoffs/toolkit-t3.md for the per-helper table. In short: simulate (multi-target hit fixed in SC), withSwap,
control, atBarrier (one and two barriers per caster, in order), startBattle/endBattle, downSummons, servants, fragmentsOf,
flying (kept path), aiPool (== ai-retry-b1 probe), memory, pinFirstPick (one-entry pool only), forceDice crit (d12+d10 -> 6+6
in COMPUTE, ar.roll.isCrit), author with waitFor/retry. A check action is needed for forceDice: Wailing Breath has no check.

## Staging World (T4, 2026-11-22): phases, real F5, fps, PC driver

Driver: `tools/staging-world/bin/stage-spec.mjs` (or `spec.mjs <spec> --staging`). ONE headless GM page on the real
server :30001 (canvas full, real GPU). Starts the server with `staging-world.mjs start` if it is down, **never `build`**.
`--keep` starts a warm daemon (control :31001, idle exit 30 min) that holds the page for the next spec; `stage-spec.mjs
status | close | eval <file>`. A driver code edit needs `close` + a fresh daemon (the daemon holds the old module);
sc-page.js / spec edits do not (both are re-read per run). Results: `results/specs/<name>-<stamp>.json`.
Specs live in `specs/staging/`; `spec.authors` is refused there (the authored state is on Staging's disk).

A real F5 cannot span one eval, so a Staging spec is a list of PHASES:
```js
export default { name, staging: true, fps: true, params: {},
  phases: [ { name: "setup + gate", check: async (SC, params, carry) => { ...; SC.carry("pre", x); } },
            { reload: true, settleMs: 3000 },            // hardReload(page), then waits for the resumed director (a pre row)
            { name: "after F5", check: async (SC, params, carry) => { carry.pre ... } } ] };
```
Each check phase is its own eval with a fresh SC (re-injected after the reload). A non-last phase ends with
`SC.end({keepBattle:true})`: seams restored, the paused sim left alone. Rows of all phases go into one ledger (same
verdict rules). A phase with VOID rows or an eval error stops the spec (later phases = VOID rows). Teardown always runs:
`cleanupSim()` + unpause. `fps:true` samples every check phase; the result has `fps.all`, `fps.phases`, `fps.spikes`.

| helper | does |
|---|---|
| `SC.pauseAt(pred, {timeout, every=5, quiet})` | 5 ms wall-clock interval; first truthy `pred()` (may be async, never re-entered) -> `game.togglePause(true, true)`, resolves `{hit, paused, dump: stateDump()}`. Timeout throws (`quiet` -> null) |
| `SC.unpause()` | unpause if paused (true when it did) |
| `SC.stateDump()` | live director (state, round, current, side, paused, every combatant's turnsRemaining / turnsPerRound / turnPriority / phaseLock / actionMemory / owner) + the scene's SAVED `directorState` + canvas tokens (ST1 STATE_READ) |
| `SC.fps.start({spikeMs=100})` / `SC.fps.read()` | rAF frame deltas: avg / p95 / worst, >33 / >100 counts; every frame over spikeMs kept with `{t, ms, state, round, turn, lastLog}`. A reload ends it; `SC.end` reads it into `result.fps` |
| `SC.driveThroughPCs({until, maxTurns=12, stuckMs=1500, cardMode="cancel", windowForceMs=null, timeout, forceEnemy=false, quiet})` | after an F5 the sim brain is gone; this plays the GM's UI for the PCs. After stuckMs in one state: TURN_START (party side) -> clicks the who-acts picker (token pill or desk Take Turn tile); DECLARE (PC) -> GM `battleDirector.forceNextTurn()`; CONFIRM -> clicks the card's Cancel (PC, or Confirm with cardMode) or Confirm (enemy card: after an F5 it waits for the GM too); STANDALONE_REACTION_WINDOW / FREE_ACTION_WINDOW -> clicks the PC reaction menu's Pass blade (expands the indicator first); any card reaction prompt -> Skip. It never forces a window (that wedged the FSM, T4 run 1) unless `windowForceMs`. Enemy turns stay with the autopilot. Unpauses a paused world. Returns `{reason, forces[], picks[], passes[], unpaused, trace[]}` (trace = every state change) |
| `SC.cleanupSim({before, all})` | `battleDirector.stop()`, waits for `directorState` to clear, deletes the `[SIM]` actors this run created (not in `carry.__simBefore`, which `startBattle` records). Pre-existing ones are listed in `kept` |
| `SC.carry(k, v)` / `SC.carry(k)` | JSON handed to the later phases (`carry` arg); `SC.simIds()` = current [SIM] actor ids |
