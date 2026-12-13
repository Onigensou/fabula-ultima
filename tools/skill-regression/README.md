# skill-regression — behavioral regression tripwire for director skills

Refactor the Battle Director engine, then run one command to see **exactly which
skills changed behavior** — instead of eyeballing one skill at a time in the UI.

It drives the standard director test harness (`FUCompanion.api.test.*`) over the
whole roster of PC skills, captures a deterministic per-skill fingerprint, and
diffs it against a committed golden. A changed damage number, a hit that became a
miss, a heal amount that shifted, a skill that started erroring — all surface as
a field-level diff.

## Requirements

- **The Foundry world must be OPEN** — or pass **`--runner`** to `capture` /
  `check` (below). The tool drives the running world through the file-IPC
  test-bridge (`worlds/fabula-ultima-2/test-bridge/`). No combat is required —
  the harness runs skills against a synthetic director context.
- A roster scene with tokens. Defaults to the **active scene**, else
  **Training Ground**. The 4 PCs (Blanche/Hina/Keren/Zarg) + 2 enemies
  (Salamander/Hellhound) on Training Ground are the standard roster.

## Usage

```bash
cd tools/skill-regression

node bin/skill-regression.js bench            # build/refresh the local Regression Bench scene (whole catalog)
node bin/skill-regression.js capture          # baseline: write goldens from current behavior
node bin/skill-regression.js check            # diff current vs goldens; exit 1 on any change
node bin/skill-regression.js check --update   # accept current behavior as the new goldens
node bin/skill-regression.js verify           # assert expected-value invariants; exit 1 on mismatch
```

## Game CLOSED: `--runner`

`check --runner` / `capture --runner` run the same collector on the **Snapshot
Runner** (`tools/snapshot-runner`; one-time setup in its README): the real Foundry client + CSB +
our module with the server faked and the world read from the LevelDB on disk
(a temp copy; the world's files are never opened). The bench is built **in that
page** by `lib/build-bench.js`, as the live gate builds it, so a bench torn down
on disk does not matter, and nothing reaches the world.

```bash
node bin/skill-regression.js check --runner --scene "Regression Bench" --dummy "Test Target Enemy"   # ~35 s, drawing off
```

- Referee (2026-11-03): **487/487 identical** to `goldens/skills.json` and to the
  real engine's capture (`snapshot-runner/capture/oracle.json`). A perturbed golden
  goes red with exit 1 (1 changed, 1 new).
- Whole catalog in ~40 s (collector ~17 s: no bridge round-trips), vs ~110 s live.
- Own snapshot dir (`snap-regression`) + port (`SKILL_REGRESSION_RUNNER_PORT`,
  default 30103), and a lock (`.state/runner.lock`), so it never collides with a
  hand-driven Snapshot Runner run or another session's gate.
- Not covered: `--full` / the `wide` golden has not been refereed on the Snapshot Runner;
  `structure` and `verify` still need the game.
- The **Stop-hook gate uses it automatically** when Foundry is closed
  (`SKILL_REGRESSION_RUNNER=0` restores the old "deferred" behaviour). A Snapshot Runner
  that cannot run (lock held, boot failure) still defers and keeps the marker.
- **Warm (2026-11-03).** The first cold `--runner` check leaves a warm runner behind
  (`snapshot-runner/bin/warm.mjs`, regression profile + bench, control port 31103,
  log `.state/warm-runner.log`). Later checks go to it:

  | check after | time |
  |---|---|
  | nothing changed | **~1 s** (was ~40 s) |
  | a world-data edit on disk (only changed docs pushed) | **~7 s** |
  | a module code edit (the page reloads + rebuilds the bench) | ~38 s, about a cold run |
  | the daemon is still starting | waits for it (~30 s), never starts a second client |

  It is still 487/487 against the golden; a `--per-skill-ms 1` control turns 6 red. It runs
  without time warp (a warped per-skill guard could time out a slow skill). Between checks
  the page is quiet and frozen: idle ~15–30% of one core, ~1.4 GB, and it leaves after
  30 unused minutes (`SKILL_REGRESSION_WARM_IDLE_MIN`). `SKILL_REGRESSION_WARM=0` turns it
  off; `--full` always runs cold. Stop it by hand: `node ../snapshot-runner/bin/warm.mjs stop --port 30103`.
- 🪤 Only a check against the gate's compute golden records a verdict for the
  gate now. A check against another `--goldens` file (a simulate golden, a
  perturbed control copy) used to record its drift as the gate's verdict.
- `--seed <n>` pins Math.random per skill (`collect.js` seedRandom): an
  `ae_name_pool` row (Draconic Roar) picks with Math.random, which forced dice do
  not cover, so its simulate fingerprint flipped run to run in the real engine too.

## Coverage: the Regression Bench (whole catalog)

The classic roster is the 4 PCs on Training Ground (~52 skills). That misses the
biggest reservoir of authored skills — the 37 **ClassTemplate** actors (the
canonical ~290-skill library), plus bosses and guests — which is exactly where a
shared-engine change silently regresses skills nobody re-tested.

`bench` builds a **local** "Regression Bench" scene holding one token per
*backbone* actor (ClassTemplates + heroes/PCs + bosses + a guest allow-list ≈ 67
actors / ~450 skills) plus a single target dummy (the `Test Target Enemy`
fixture). It is **not shipped as world data** — a fresh clone regenerates it by
re-running `bench`; only the goldens + tooling are committed. The backbone is
computed live from actor props (`class_facet` / `char_identity` / `isBoss` /
guest names), so new class templates and bosses are picked up automatically.

```bash
node bin/skill-regression.js bench --json     # build + print the selected roster
# → capture the whole-catalog golden against it:
node bin/skill-regression.js capture --scene "Regression Bench" --dummy "Test Target Enemy"
node bin/skill-regression.js capture --scene "Regression Bench" --dummy "Test Target Enemy" \
     --mode simulate --goldens goldens/skills-simulate.json
```

### The `wide` profile — every actor, every activatable type

The backbone deliberately excludes ordinary monsters/NPCs, which left **441
wired instances unreachable purely because their owner was never placed**, plus
another 44 blocked by the `Active`/`Spell` type filter. Two flags close that,
and they must be passed to **`bench` AND `capture`/`check` alike** — passing them
to only one silently under-covers (the bench places actors whose items are then
filtered out, or omits actors whose items would have been collected):

```bash
node bin/skill-regression.js bench   --full --include-types "Active,Spell,Attack,Item"
node bin/skill-regression.js capture --full --include-types "Active,Spell,Attack,Item" \
     --scene "Regression Bench" --dummy "Test Target Enemy" --goldens goldens/skills-wide.json
node bin/skill-regression.js check   --include-types "Active,Spell,Attack,Item" \
     --scene "Regression Bench" --dummy "Test Target Enemy" --goldens goldens/skills-wide.json
```

`--full` places every actor owning a collectable item (140 actors / **783
skills**, vs 66 / 489); `--include-types` adds monster basic `Attack`s and
consumable `Item`s. Runtime ~230 s capture, ~230 s check.

**Read "783" honestly.** Of the 783 entries: **44 are failure-only** (43
`skip.json` entries + 1 timeout) and **400 are `ok` but hollow** — no roll, no
damage, no healing, empty `perTarget`, which is what COMPUTE legitimately
produces for a buff/status skill. **339 carry substantive behavioral signal.**
The other 444 still diff (an entry that starts erroring, or stops being hollow,
is a real signal) but do not prove the skill works. Coverage of the *config* for
all of them is `structure`'s job, not this golden's.

🪤 `count` in the header sums tasks RUN, not unique keys. The first cut of this
golden shipped 780 keys under a 783 header, because `--full` places two distinct
actors both named `Hellhound (Reanimated)` and embedded item ids collide across
documents — so the disambiguation suffix collided too and three fingerprints
were silently overwritten, with the survivor depending on token iteration order.
The suffix now carries the actor id (`#<actor4>:<skill6>`) and the driver
**throws** if `keys !== count`, so a short golden can never be written again.

It is a **second golden, not a replacement** — `goldens/skills.json` stays the
fast everyday tripwire the Stop-hook gate uses, and `skills-wide.json` is the
long-tail sweep you run after engine work. Executable coverage of wired docs
went **234 → 510 instances (140 → 300 distinct)**.

`Passive` and blank-`skill_type` docs are deliberately NOT collectable here:
they have no activation, so COMPUTE would only ever record `ok:false`, which is
noise rather than coverage. Their config is protected by `structure` instead.

In **bench mode** (`--dummy` set) the dummy is the single offensive target and
**every other token is a caster regardless of disposition** (ClassTemplates are
enemy-disposition but still get fingerprinted); support skills target self. A
skill that errors on a bare template actor fingerprints as a stable `ok:false` —
still a valid diffable baseline. Without `--dummy` the classic
ally=caster / first-enemy=target behaviour is unchanged.

Runtime: **~110 s** for the full 491-skill compute pass (`bench` 2 s + `check`
**109 s** + `teardown` 3 s; measured 2026-08-08, reproduced at 108 s).

It was **1294 s** until the module-reuse fix below. The old cost was ~2.6 s/skill,
and the dominant term was not the engine work — it was the test harness's
per-call cache-bust re-fetching, re-parsing and re-evaluating **1.5 MB of module
source on every single skill** (measured 925 ms of raw `import()` per call, plus
the cold-module cost downstream: ~713 MB of module churn per sweep).
`loadDeps()` now takes an optional `depsToken`; the collector issues **one token
per bridge page**, so the first skill in a page loads fresh and the other 29
reuse it. Freshness is preserved at page granularity — every page is a new bridge
call with a new token — and callers that pass no token (all interactive use) keep
the per-call bust that makes single-file edits take effect without a reload.
Verified by re-running the whole catalog against the unchanged golden: **491/491
identical**. `--no-deps-reuse` restores the old path.

⚠ An earlier "~1 min" figure here was wrong by 20× and is what sized the Stop
hook's old 420 s cap — which silently killed every whole-catalog run a third of
the way through. Re-measure before changing any timeout; use `--caster` /
`--limit` for a fast subset. `skip.json` is a committed list of interactive
`open_action_menu` skills that only ever record `reason:"timeout"` at COMPUTE (a
12s guard each); they're recorded as `reason:"skipped"` instead, which removes
that dead time with no loss of real compute signal. `capture` and `check` both
auto-load it (so they stay consistent); `--no-skip` disables it (e.g. to
re-measure which skills still time out — add any new ones to `skip.json`). Paging
handles the bridge's 5-min cap; use `--caster` / `--limit` for fast subsets.

## Config coverage: `structure`

The behavioral golden only records what COMPUTE *does*. Three whole classes of
change are invisible to it, and each shipped a real defect on 2026-08-09 while
`check` stayed green:

1. **Config COMPUTE never reads.** `skill_tags: "dance, managed"` is the key the
   Dance framework matches on to bill the MP and set the `Dancing` marker. 26
   wired dances lost it in a sync; the golden did not move. Same for
   `target_eligibility` (the action-picker filter) and for an AE change VALUE —
   Wardancer's `+SL` was ungated and nothing noticed.
2. **Skipped skills.** A `skip.json` entry records `reason:"skipped"` and
   nothing else, so an interactive skill has no content coverage at all.
3. **Skills that leave the roster.** The collector only walks *usable* skills,
   so flipping `skill_type` to Passive drops a doc out — it reports `REMOVED`
   once and is then unwatched forever.

`structure` fingerprints the **document** instead of the run: every skill-shaped
doc in the world, usable or not, skipped or not. No bench, no COMPUTE, no target.

```
node bin/skill-regression.js structure            # diff vs goldens/structure.json (exit 1 on drift)
node bin/skill-regression.js structure --update   # re-baseline
```

**2074 docs in ~4 seconds** — versus 489 skills in ~2 minutes for `check`, and
4.2x the coverage. The Stop-hook gate runs it on every evaluation for that
reason; it is never fatal on its own error (a missing golden or a closed bridge
must not read as drift).

### The seventh carrier — gear that implements itself as NUMBERS

Until 2026-08-17 the collector admitted a doc only if it had `*_table` rows, an
`on_`/`pre_activate_effect_ref`, or an AE with changes — the six-carrier rule.
That rule calls a finished weapon a shell. Hina's **Dark Orbit** puts its entire
"+1 Defense and Magic Defense" in `item_def_bonus` / `item_mdef_bonus` with no
AE at all, so it was dropped here *and* unreachable by `check` (unowned masters
are never on the bench). **Nothing watched it.**

Measured: **875 docs** were implemented purely in stat props, `condition_*`,
`*_logic_*`, or a `set_bonus_table`. That was the gear gap. `take()` now also
admits a doc carrying any of:

`item_def_bonus` `item_mdef_bonus` `check_bonus` `damage_bonus` `item_baseDef`
`item_baseMdef`, any non-blank `condition_*` or `*_logic_*`, a `*_ef` affinity
that differs from the default, or a non-empty **`set_bonus_table`**.

🪤 **`set_bonus_table` is the THIRD authored table**, alongside `effect_table`
and `reaction_config_table` (`set-bonus.js:110,382`, `set-bonus-hooks.js:61,68`).
An Equipment Set master carries *nothing else* — no AE, no ref, no stat prop —
so leaving it out kept **11 shipped set mechanics** (Milky Holstein, Bloodied
Chivalry, Royal Retainer, …) watched by nothing, in a commit whose whole point
was to end exactly that.

🪤 **Test the string, not `Number()`.** These props hold FORMULAS as often as
numbers — Fafnir's Ruinous Breath is `damage_bonus: "300 / ACTION_TARGET_COUNT"`
— and `Number()` turns a formula into `NaN`, which a `Number.isFinite()` guard
then rejects. The first cut dropped the richest carriers for that reason.

🪤 `*_ef = 100` is the default on *every* item — presence proves nothing, only a
value that DIFFERS is a carrier. Admitting on presence would add ~3000 docs of
pure noise.

🪤 `hp_bonus` / `mp_bonus` / `ip_bonus` / `init_bonus` / `magic_bonus` were in
the first cut of `STAT_KEYS` and are **not real** — 0 occurrences across 3937
docs and 0 engine reads. Removed; don't re-add a key without grepping the engine
for it first.

Because the fingerprint is a **denylist** (everything watched unless declared
churn), these docs needed no new fingerprint code — only the gate had to stop
dropping them.

**What it watches is a DENYLIST** — every authored prop, minus a short list of
churn — plus every `effect_table` / `reaction_config_table` row and every AE's
`transfer` / `statuses` / `tags` / flags / **change values** and any
`reactionConfig` it carries.

It was an allowlist of 28 hand-picked props until 2026-08-10, which made every
prop nobody thought to list a permanent blind spot. Both of the last two
additions (`availability_formula`, `duration`) were found the same way — a real
edit produced *no drift* — which is the failure mode announcing itself twice. A
census of the corpus (3557 skill-shaped docs, 141 distinct prop keys) showed
**113 of 141 keys unwatched**, including `custom_logic_action` /
`custom_logic_resolution` / `passive_logic_action` (**executable behaviour** — 255
docs between them) and `weapon_range`, the exact prop whose blank value silently
killed 10 melee gates. Each was confirmed read by engine code, not inferred from
its name.

Ignored as churn: ids/uuid/img/name (name is the golden's *key*), prose
(`description`, `skill_information`, `flavor_text`, `set_description`,
`details_roller` — zero engine readers between them), `level` / `max_level`
(legitimately per-copy), battle logs, animation timing + scripts + asset URLs,
CSB bookkeeping, and menu label/description text. ⚠ `heroic_requirement` reads
like prose but `requirement-eval.js` parses it, so it is **content**.

Two mechanisms keep the golden readable rather than doubling it: **template
defaults are suppressed** (species affinities at 100, unset flags at false, unset
numerics at 0 — ~33k inert entries), and **values over 240 chars are stored as a
content hash**, which is still an exact change detector without embedding 88 HTML
scripts. Net effect measured over the real corpus: **27 → 81 props watched on the
same 1184 docs, for +4% golden size.**

Self-tested against the corpus offline (`old vs new` on real documents): six
injected defects — edited `custom_logic_action`, cleared `weapon_range`, edited
`passive_logic_action`, changed `set_name`, dropped `skill_tags: dance`,
rewritten `heroic_requirement` — are **all** reported, where the allowlist caught
only `skill_tags`. Two controls (reworded description, nudged animation timing)
stay silent in both, and no previously-watched prop was lost.

## Game-CLOSED audits: `parity` and `census`

Everything above needs the world open. These two are pure source/export reads —
milliseconds to ~3 s, no bridge — so they run while Foundry is shut for a
commit, and the Stop hook runs them even on a closed-game turn, which used to
produce no signal at all.

```
node bin/skill-regression.js parity          # rig vs live payload
node bin/skill-regression.js census [--all]  # golden vs engine reads
```

### `parity` — does the TEST RIG supply what the LIVE dispatch supplies?

`state-handlers.js` spreads a shared `actionBase` into every CONFIRM-stage
trigger payload. The harness used to hand-roll its own literal, so every field
`actionBase` supplies was **absent under test**. The direction of failure is the
danger: a missing identifier resolves to `0`/blank, and for a `== 0` gate that
is the PERMISSIVE answer —

```
Cataclysm: "… && ACTION_DURATION == 0 && …"
payload.skillDuration undefined -> rank 0 -> "instantaneous"
=> a SCENE spell PASSED an instantaneous-only gate under the harness,
   while correctly failing in play.
```

A test that cannot fail is worse than no test. `parity` compares the **assembled
payload** on each side (scan literal ∪ whatever base it spreads), located by
trigger string rather than position. Exempt fields live in `HARNESS_EXEMPT`
(`lib/payload-parity.js`) with the reason each cannot apply.

🪤 It compares payloads, not bases — an earlier version compared the two bases
and produced six false "missing" for keys the harness states in its own literal.
🪤 If either literal cannot be located it reports a **failure**, never a pass: a
silent "0 keys, all good" is the very bug it exists to catch. (The first draft
did exactly that — its hand-rolled comment stripper hit an apostrophe inside a
comment, blanked the rest of the literal, and reported ✓ off 4 of 25 keys. It
now reuses `engine-fingerprint.stripComments`.)

Self-tested: deleting `skillDuration` from the harness base makes it report
`MISSING skillDuration` and exit 1.

### `census` — what is the config golden BLIND to?

Tallies every prop key across every skill-shaped doc in the authored export,
cross-references which the engine actually READS, and reports the intersection
the golden treats as churn. Under a denylist that list should be empty.

Reader detection is **props-qualified** (`props.<key>`, `p.<key>`,
`props["<key>"]`, `readProp*(…, "<key>")`) — a bare `.name`/`.level` match is
useless, since those exist on every Foundry document, and the first draft
reported 13 "blind spots" that were all same-named document fields.

Engine-read props that are deliberately churn live in `ACKNOWLEDGED`
(`lib/census.js`) **with a reason each**, so a genuinely new blind spot appears
alone instead of buried in 13 lines of known noise — a gate that cries wolf gets
ignored. A stale acknowledgement (key gone, or now watched) is reported too.

`--all` lists every key with docs/distinct/watched/readers; `--json` gives the
table. Also the cheapest way to size a bulk edit before opening the world.

Self-tested: moving `weapon_range` into `CHURN_PROPS` makes it report exactly
that one blind spot, naming its readers.

## Correctness invariants: `verify`

The golden answers "did behaviour **change**"; `verify` answers "is it
**correct**". It runs the hand-authored scenarios in `expectations/*.json` and
checks **invariants** — facts that hold regardless of balance tuning (no resolve
error, affinity routing, a heal raises HP, a crit sets the crit flag) — so they
don't churn on every rebalance the way exact numbers do. See the header of
`lib/verify.js` for the spec schema + the derived signal list. Seed suite:
`expectations/core-invariants.json` (re-confirm/expand on first game-open run).

## Enforcement: auto-run after skill edits

Two hooks (wired in `.claude/settings.json`) make the check unavoidable when
skill-engine code or world actor data changes — the world-export pre-commit hook
can't cover this because it runs game-*closed* and this check needs the game
*open*.

- **PostToolUse** (`hooks/on-skill-edit.js`) — on an Edit/Write to a Battle-
  Director skill-engine file (`skill-*.js`, `*reaction*`/`*reactor*`,
  `state-handlers.js`, `states.js`, `damage-ruleset.js`, `card-mutations.js`,
  `template-field-registry.js`), writes a session marker
  (`.state/pending.json`, gitignored). Cheap; never blocks. Its
  `worlds/.../data/actors/**` branch is a **backstop only** — see the data
  witness below for why it can never fire on its own.
- **Stop** (`hooks/regression-gate.js`) — at end of a turn that set the marker
  **or in which actor data changed**:
  engine code **semantically unchanged** since the last completed check → clear
  the marker, one-line note, **skip the sweep** (see below);
  game **closed** → keep the marker + print a one-line "deferred" reminder;
  game **open**, drift → clear marker, surface a concise NEW/CHANGED/REMOVED
  summary once (advisory — review; re-baseline with `check --update` if
  intended); game open, clean → clear marker. A kill-timer caps the run so a
  wedged bridge can't freeze turn-end. Override scene/mode via
  `SKILL_REGRESSION_CHECK_ARGS` (e.g. `--scene "Regression Bench" --dummy "Test Target Enemy"`).

**Wire them with `$CLAUDE_PROJECT_DIR`, never a relative path.** A hook runs in the
session's *current* folder, and sessions change folders (the runner tools are run
from `tools/fvtt-playwright`). Written as `node tools/skill-regression/hooks/...`,
both hooks failed with "Cannot find module" from any subfolder, silently: measured
over 7 days (2026-11-03), 158 of 336 Stop runs and 418 of 421 PostToolUse records,
so engine edits were mostly never marked and their check never ran.
`.claude/settings.json` is not tracked; each machine needs:

```json
{ "hooks": {
  "PostToolUse": [{ "matcher": "Edit|Write|MultiEdit", "hooks": [{ "type": "command",
    "command": "node \"$CLAUDE_PROJECT_DIR/tools/skill-regression/hooks/on-skill-edit.js\"", "timeout": 15 }] }],
  "Stop": [{ "hooks": [{ "type": "command",
    "command": "node \"$CLAUDE_PROJECT_DIR/tools/skill-regression/hooks/regression-gate.js\"", "timeout": 900,
    "statusMessage": "skill-regression: checking for behavioral drift…" }] }]
} }
```

#### The semantic gate — why most engine turns cost nothing

The trigger above is a **path** match, so it used to fire the full ~22 min sweep
for a comment rewrite, a re-indent, or a turn that edited an engine file and then
reverted it. `lib/engine-fingerprint.js` hashes the engine source with comments
stripped and formatting normalized (**54% of those 1.6 MB is comments and
indentation**), and the hash of the code a verdict was reached on is recorded in
`.state/verified.json`. When the marker is engine-only and the hash still
matches, the sweep is skipped — the check could only reproduce its previous
verdict.

- The hash is written by the Stop hook **and** by a manual full `check` /
  `check --update` / `capture`, so re-baselining by hand doesn't cost a re-sweep.
- It is **never** written for a `--caster` / `--limit` run: a subset proves
  nothing about the rest of the catalog.
- The skip is **never** taken when world actor data also changed — the hash
  covers code only.
- Recorded on drift as well as on clean: the check *did* evaluate that code, and
  re-running it next turn would only reprint the same summary at full cost. The
  skip line then **carries that verdict forward** — `⚠ … reported N skills of
  drift, still unreviewed` rather than a `✓`, so unreviewed drift can't read as
  clean just because the sweep was skipped.
- The comment stripper is string/template/regex-aware (all 23 engine files still
  `node --check`-parse after stripping). Any confusion in it changes the hash
  rather than preserving it, so the failure direction is a **redundant run**,
  never a missed regression.

#### The data witness — why authoring now schedules a check at all

The PostToolUse trigger can only see `Edit|Write|MultiEdit`, and world actor data
is never written that way: game-open writes go through the test-bridge (evalGM,
invoked from Bash) and game-closed writes go through safe-edit (a Node script,
also Bash). So its `worlds/.../data/actors/**` branch **never fired once** —
authoring a skill scheduled no regression check, and the golden went stale until
someone ran `check` by hand. Matching `Bash` instead would mean sniffing
arbitrary command strings for "did this write actor data", which fails silently
in the wrong direction.

`lib/data-witness.js` has the **writers report** instead, each from the one
chokepoint it owns:

| when | who reports | how |
|---|---|---|
| game OPEN | `_test-bridge.js` | Foundry's own document hooks → a monotonic counter in the heartbeat (`state.json`) |
| game CLOSED | `tools/safe-edit/lib/db.js` | first write to the `actors` collection bumps `.state/data-writes.json` |
| game CLOSED | `world-pack install` | announces the wholesale collection swap by hand (it moves shard files, bypassing `db.js`) |

Because the open-game half rides Foundry's hooks, it covers **sheet edits and
other modules**, not just our own scripts. The two counters combine into one key
stored beside the engine hash in `.state/verified.json`; the gate skips only when
**both** still match, and it now runs on a data change even with no marker at all.

- **Play churn is deliberately excluded**, or a live session would sweep every
  turn: `updateActor` is not watched (that is where hp/mp/resources live), an
  item update must touch `name`/`system.props`/a CSB or companion flag, and an
  ActiveEffect must be a `transfer` AE or carry a `reactionConfig` — a plain
  combat status is play, not authoring.
- **Counter unavailable ⇒ fall back, don't sweep.** An older module still loaded
  in the browser, or a boot that could not seed its counter from the previous
  heartbeat, reports `seeded:false`; the gate then decides on the engine hash
  alone — exactly the behavior that existed before this — rather than sweeping
  every turn until someone reloads.
- The counter **survives a reload** (seeded from the previous heartbeat), so an
  ordinary F5 does not cost a sweep. Flushing is leading-edge plus a 2 s trailing
  edge, so the first write of a burst reaches disk in milliseconds — a
  trailing-only debounce would lose the bump entirely if the page reloaded inside
  the window, and authoring-then-reloading is routine here.

Typical loop: `capture` once on a known-good engine → refactor → `check`. A clean
run prints `✓ no behavioral changes`; a dirty run lists NEW / REMOVED / CHANGED
skills with the exact fields that moved, e.g.

```
~ CHANGED (2) — behavior differs from golden:
    ~ Hina / Ignis Finis
        perTarget.0.damage: 42 → 55
    ~ Zarg / Barrage
        perTarget.1.hit: true → false
```

### Options

| flag | meaning |
|------|---------|
| `--mode compute\|simulate` | `compute` (default): read-only, safe mid-battle. `simulate`: richer (writes + card HTML), gated — see below. |
| `--caster <ActorName>` | Restrict to one caster (fast smoke test). |
| `--limit <N>` | Cap total skills. |
| `--scene <SceneName>` | Roster scene (default: active / Training Ground). |
| `--goldens <path>` | Golden file (default `goldens/skills.json`). |
| `--json` | Machine-readable `check` output (for CI/piping). |
| `--no-deps-reuse` | Cache-bust the harness modules per skill (pre-2026-08-08 path, ~12× slower). Escape hatch if module reuse is ever suspected of leaking state between skills. |

⚠ `--goldens` defaults **per mode** (`skills.json` for compute,
`skills-simulate.json` for simulate). It used to default to `skills.json`
regardless, so a `capture --mode simulate` that omitted `--goldens` overwrote the
compute baseline — the one every `check` and the Stop-hook gate depend on.

⚠ The **simulate** golden is not fully deterministic: skills that pick a random
status (e.g. `Hina / Draconic Roar`, Enraged vs Poisoned) differ between two runs
of the *same* code. Forced dice pin the attack roll, not that pick. Compute mode —
what the gate uses — is stable.

## How it works

- **Roster**: every ally-disposition token on the scene is a caster; the first
  enemy token is the offensive target. Support skills target the caster itself
  (always a valid, stable target).
- **Skills**: each caster's embedded `Active` + `Spell` items, in deterministic
  (name, id) order.
- **Determinism**: fixed dice (`force: {rA:5, rB:6}`) and pinned formula
  identifiers (`override: {SL:5, CHAR_LEVEL:50, BOND_COUNT:4, BOND_STRENGTH:4}`)
  so a PC levelling up or a bond changing does **not** churn the golden — only an
  engine or skill-data change does. The pinned values are recorded in the golden
  header.
- **Fingerprint (compute mode)**: `{ ok, roll (hr/crit/fumble), hasDamage,
  hasHealing, element, perTarget:[{hit, damage, resource, affinity, grant,
  grantRes}] }`. Read-only — no document writes, no prototype patching.
- **Fingerprint (simulate mode)** additionally captures `writes` (per-actor prop
  patches + AE applied/removed) and `cardHtml` (the normalized action-card HTML
  the player would see). This is the richest signal, especially for buff / heal /
  status skills whose real effect lands in RESOLVE.
- **Paging**: the bridge caps one `evalGM` at 5 minutes, so the driver walks the
  roster in pages of 30 skills, one bridge call each, and merges. A full 4-PC
  compute run is ~52 skills in ~100s.
- **Per-skill guard**: each harness call races a 12s timeout. A skill whose
  `open_action_menu` would *prompt* at COMPUTE (interactive) can't wedge the
  batch — it's recorded as `ok:false, reason:"timeout"` (a stable, diffable
  state) and any dialog it spawned is closed. To exercise such a skill for real,
  pass its menu picks via the collector's `picks` option, or add it to a `skip`
  list.

## compute vs simulate — which to use

- **compute** (default) is **safe to run mid-session**: it never writes and never
  patches document prototypes. Its fingerprint is rich for **offensive / damaging
  skills** (hit routing, damage, affinity) but thin for pure buff/heal/status
  skills, whose effect only materializes in RESOLVE.
- **simulate** runs RESOLVE under write-capture and captures everything, but it
  **globally monkey-patches** `Actor/Item/ActiveEffect.prototype` for each call
  window. If a live battle resolved an action during that window the real write
  would be intercepted (not committed) → data loss. The collector **refuses**
  simulate mode when the director is mid-action (`COMPUTE/RESOLVE/CONFIRM/TARGET`);
  run it when the battle is idle or no director is running. Prefer simulate for a
  thorough baseline; prefer compute for a quick mid-work sanity check.

## Reproducibility & caveats

- A golden is valid **against the same roster it was captured on**. Caster stats
  and target defenses/affinities are *live actor state* (deliberately — a skill
  genuinely behaves differently on a stronger caster), so re-capture if you
  change an actor's build or swap the roster.
- Capturing while a **live battle** is applying buffs/debuffs to the roster
  enemy can shift affinity/defense and show up as a spurious `CHANGED`. For a
  trustworthy baseline, capture when the roster is quiescent.
- Each harness call re-imports the director module edges with a cache-bust
  (that's how it always tests latest disk). A large batch therefore grows the
  browser's module map for the session — harmless, cleared on the next world
  reload. A reload after a big `simulate` capture is a good hygiene step.

## Files

```
bin/skill-regression.js   CLI: bench | capture | check | verify
lib/collect.js            in-world collector body (sent as evalGM code)
lib/build-bench.js        in-world Regression Bench builder (evalGM code)
lib/verify.js             in-world invariant runner (evalGM code)
lib/bridge.js             test-bridge round-trip client
goldens/skills.json       committed golden (behavioral baseline; bench, 482 skills)
goldens/skills-simulate.json  simulate-mode golden (writes + AE + card)
skip.json                 interactive skills recorded as 'skipped' (keeps runs ~1 min)
expectations/*.json       hand-authored correctness invariants for `verify`
hooks/on-skill-edit.js    PostToolUse marker writer (enforcement)
hooks/regression-gate.js  Stop-hook gate that runs `check` (enforcement)
.state/                   local session marker (gitignored)
```


---

## From CLAUDE.md (moved 2026-12-13)

### Regression safety net (summary moved from CLAUDE.md)

Authoring a new skill usually edits **shared** engine code, which can silently regress *other* skills. Run before/after touching the skill engine:

- `node tools/skill-regression/bin/skill-regression.js bench` - build the local whole-catalog **Regression Bench** (ClassTemplates + heroes + bosses + guests ~ 450 skills; not shipped as world data). Then `capture --scene "Regression Bench" --dummy "Test Target Enemy"` for the coverage golden.
- `... check` - diff current behavior vs golden (did anything change?). Bare `check` = FALSE drift; pass `--scene`/`--dummy`.
- `... verify` - assert correctness **invariants** from `expectations/*.json` (is it right, not just unchanged?).

**Enforcement is automatic:** a PostToolUse + Stop hook pair (in `.claude/settings.json`) re-runs the compute `check` at end of any turn that edited skill-engine code or `worlds/.../data/actors/**`, surfacing drift inline. With Foundry closed it runs the same check on the **Snapshot Runner** (`check --runner`, 487/487 vs the golden): the first is a ~40 s cold run that leaves a warm runner behind (:30103/:31103, leaves after 30 idle min); then ~1 s, ~7 s after a data edit, ~38 s after a code edit. It defers only when that cannot run (`SKILL_REGRESSION_RUNNER=0` restores deferring, `SKILL_REGRESSION_WARM=0` keeps it cold). Wire both hooks as `node "$CLAUDE_PROJECT_DIR/tools/skill-regression/hooks/..."`: a relative path fails silently whenever the session is in a subfolder (measured: about half the Stop runs and nearly every edit marker in a week). Memory: `reference_skill_regression_tool`.

### Three audits that need NO game - run them before you start

Pure source/export reads (milliseconds to ~3 s), so they work while Foundry is shut, and the Stop hook runs them even on a closed-game turn.

```
node tools/skill-regression/bin/skill-regression.js parity    # rig vs live payload
node tools/skill-regression/bin/skill-regression.js census    # golden vs engine reads
node tools/skill-regression/bin/skill-regression.js formulas  # do gate formulas MEAN anything
```

- **`parity` - before trusting ANY gate test.** Does the test rig supply every action-level field the live dispatch supplies? A missing identifier resolves to `0`/blank, and for a `== 0` gate that is the PERMISSIVE answer, so the gate **passes under test and refuses in play**. That exact hole let a Scene spell pass an instantaneous-only gate; `parity` then immediately found two more (`hr`, `hitMargin`). Treat it as a precondition, not a debugging step.
- **`census` - before a task that touches more than a handful of docs.** Which props does the ENGINE read that the config golden treats as churn? It also prints the corpus shape (docs and distinct values per prop), the cheapest way to size any bulk edit *before* opening the world. The one-off version found 113 unwatched keys including 255 docs of executable `custom_logic_*`; `--all` lists every key, `--json` gives the table.
- **`formulas` - after authoring or editing ANY gate formula.** Parses every authored `availability_formula` / `target_eligibility` / `condition_formula` / `target_filter` / `focus_max_formula` and checks each identifier against the resolver's real vocabulary. It exists because the evaluator fails SILENTLY in two opposite directions: unparseable text returns the CALLER's fallback (skill-picker passes `1`, so the gate simply does not apply), while a typo'd identifier folds to `0` and permanently blocks the skill while still showing its authored reason - indistinguishable from working correctly. `--self-test` proves the audit can still go red (its first draft had three false positives; the vocabulary is `case` arms **plus** `name === "X"` branches, `startsWith` prefixes, and caller-injected `vars`).

**Front-load the offline pass generally.** `worlds/<world>/_authored-export/` is the whole corpus as readable JSON - game-closed, greppable, safe to analyse in bulk. Deciding what to change there, then opening the world once to write it, is dramatically cheaper than discovering the shape through bridge round-trips. The Grep tool skips `tools/` (gitignored); use shell `grep` there.
