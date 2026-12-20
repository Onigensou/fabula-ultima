# Skill & Equipment Authoring Guideline

A distilled, reviewable rule list for authoring skills and equipment in this
world, derived from the verified skills/equipment already shipped. This is the
**quick checklist**; the deep rationale lives in
[skill-authoring-canon.md](skill-authoring-canon.md) (structure/canon) and
[battle-director-dev-guide.md](battle-director-dev-guide.md) (onboarding). Read
this before authoring; consult those two when a rule needs its "why".

Each rule names a real, verified example so it stays grounded.

## Corpus snapshot (measured 2026-08-02, `_authored-export`)

What the house actually ships — use it to check that a design is *ordinary* before
inventing something. 590 configured skills, 416 reaction rows, 1808 effect rows.

- **effect_kind** — `apply_ae` 481, `chain` 322, `targeting` 165, `grant` 152,
  `open_action_menu` 101, `deal_damage` 71, `adjust_damage` 55, `remove_tagged_ae`
  48, `consume_resource` 48, `free_action` 42, `consume_charge` 41, `adjust_cost`
  36, `change_damage_element` 30. If your design needs a kind outside this set,
  re-read H1 before adding one.
- **reaction_trigger** — `conflict_start` 57, `creature_deals_damage` 51,
  `creature_will_deal_damage` 49, `creature_performs_action` 40, `turn_start` 31,
  `creature_targeted_by_action` 26, `creature_lose_resource` 20,
  `creature_defeated` 18, `turn_end` 16.
- **passive_mode** — `ask` 183, `force` 129, `on` 104. `ask` is the default
  posture: give the player the choice unless the rule is mandatory (`force`) or a
  silent always-on (`on`).
- `chain` being the #2 kind is the composition idiom: build a multi-step effect as
  a chain of small rows, not one bespoke kind.

---

## A. Where behavior lives (structure)

- **A1 — All conditional / triggered / passive behavior goes in
  `reaction_config_table` + `effect_table` rows, never top-level
  `system.props.*` fields.** The Skill Effects panel exposes only
  `On-Activate Effect Ref`. Deprecated homes: `post_damage_effect_ref`,
  `passive_check_bonus_formula`, `passive_damage_bonus`, `<class>_passive: true`.
  ⚠ **"Deprecated" here means "closed to NEW authoring", not "dead".**
  `post_damage_effect_ref` is still honored at runtime — `skill-effects.js` reads
  `ctx.firePoints.post_damage_effect_ref` with a legacy raw-prop fallback, and
  `skill-picker.js` still detects it — and **7 shipped skills still depend on it**
  (Drain Spirit across 5 actors, Fling, Muleta). Don't "clean up" those props
  expecting a no-op; migrating one means moving the behavior to a reaction row and
  re-verifying the skill.

- **A2 — Walk the decision tree to pick the home.** Turn-menu activation →
  `on_activate_effect_ref`; external event → reaction row; buff/debuff on
  another creature → AE with `reactionConfig`; N-uses / duration → AE with
  charges; always-on-while-owned → `transfer:true` AE, no reaction.
  *(Dodge's `bonus_defense += ${level}$` is a pure transfer-AE passive.)*

- **A3 — A true passive is an AE that just BE's, not a `turn_start` force-reaction
  that re-applies a self-AE.** Spending a trigger dispatch on an always-on bonus
  is a canon violation.

- **A4 — Scope a skill row to its own item with
  `reaction_source_skill: "<exact name>"` when it should fire ONLY when that
  skill/weapon acts.** Without it the row is *ambient* and fires on every
  qualifying action (it will leak onto basic attacks). `skill_type` does NOT
  gate reactions.

  **Ambient is the majority case and usually correct — don't "fix" it reflexively.**
  180 shipped rows carry neither `reaction_source_skill` nor a `condition_formula`,
  and most should: Counterattack (`creature_hit_by_action`), Undead
  (`conflict_start`), Curse (`creature_defeated`) are *about the event*, not about
  a skill the owner used. Ask "does this describe something the OWNER did, or
  something that HAPPENED to them?" — only the former needs scoping. The test for a
  leak is behavioral: does it fire on a basic attack where the RAW text wouldn't?

## B. Cost / resources

- **B1 — One cost source of truth, never two.** Either legacy
  `system.props.cost = "10 MP"` (parsed at CONFIRM) **or** a `consume_resource`
  row in the chain — never both, or the player is charged twice. There is no
  engine guard.

- **B2 — On a reaction skill, `cost` is display-only.** Reactions never reach the
  action-card debit phase; the real debit is `consume_resource` in the chain.
  *(High Speed: `cost:"10 MP"` for the tooltip, `consume_resource` does the work.)*

- **B3 — A rider that BUYS something on someone else's action bills with
  `adjust_cost`, not `consume_resource`.** "Spend 10 MP to target one additional
  creature" is part of what THAT action costs: an `adjust_cost` row
  (`cost_resource`/`cost_operation: add`/`cost_amount`) folds into the action's
  cost, shows on the card's cost bullet, and is debited once at RESOLVE. A
  `consume_resource` row debits immediately when the reaction fires, so the player
  pays before the action commits and the card never shows the real total. A
  POSITIVE delta may seed a resource the action doesn't natively charge (a
  surcharge on a free Attack); a discount / waive still can't conjure one.
  *(Barrage; Cataclysm's overcharge; Hypercognition's discount is the same row
  with a negative amount.)* Affordability for such a purchase is gated where the
  player commits to it, since no in-chain debit remains to abort on an empty pool.

- **B3a — A surcharge that scales with how many extra targets were bought writes
  `cost_amount: "<per-unit> * ADDED_TARGET_COUNT"`.** The token reads the live
  `add_target` sink in-chain and the count stamped on the candidate at
  card-mutation Phase 2c, so one row prices both the preview and the debit.
  Before any pick exists it resolves to **1** — that is deliberate: the only
  reader at that point is the pre-picker affordability gate, whose question is
  "can you afford one increment?". The gate then re-prices once the picks are in
  and bails (spending nothing) if the player over-bought.
  *(Linked Invocation: `10 * ADDED_TARGET_COUNT`, up to SL extra creatures.)*

## C. Reactions & UI phase

- **C1 — The trigger's phase picks the UI, not the author.** Pre-resolve
  (manipulates the pending action) → pills on the action card. Post-resolve
  (Counterattack, Absorb MP, Painful Lesson) and standalone (turn/round
  start/end) → token-anchored menu.

- **C1a — There are exactly TWO surfaces, and no third.** (1) Action-card
  pills, while an action is IN FLIGHT, to manipulate that action's outcome;
  (2) token-anchored pill list, when NO action is pending. The deciding
  question is *"is there a pending action whose outcome this changes?"* — not
  *"when does it fire"*. A reaction that changes what an in-flight action does
  to you belongs on the CARD even though nothing has landed yet.

- **C1b — Incoming `adjust_damage` has TWO homes; choosing the wrong one is a
  silent behavior change, not a preference.** `creature_targeted_by_action` →
  card pill, soak previewed BEFORE Apply
  (`card-mutations.applyAdjustDamageMutation`). `creature_takes_damage` →
  opt-in prompt at HP-write (`skill-effects.resolveDamageReactions`, the Mercy
  family). Keren's Stubborn Scion is the FIRST and must stay there — moving it
  would cost the pre-Apply preview, the pill UI and its interactive d6 roll.
  Note `creature_targeted_by_action` is not in `TRIGGER_PHASE` at all, so C1's
  phase map does not classify it. Full rule:
  [skill-authoring-canon.md](skill-authoring-canon.md) → "The two-surface rule".

- **C2 — Add a missing trigger as a new canonical trigger** (with subject side +
  filter matrix + template dropdown entry) rather than hardcoding behavior in the
  engine.

## D. Player choices & UX

- **D1 — A choice that feeds an effect AMOUNT must be captured pre-card
  (`pre_activate_effect_ref`), never mid-chain.** Pre-card picks are frozen with
  the dice, so preview == commit; a mid-chain `VAR_` read at COMPUTE resolves to
  0 and the engine throws. *(Elemental Shard / Meteor Shower:
  `prompt_element` → pre_activate.)*

- **D2 — Options / pickers surface before the action card**
  (`open_action_menu`, element/number prompts). Mid-chain prompts are allowed
  ONLY when their value never feeds an effect amount.

- **D3 — AE naming = skill name verbatim; multi-option uses `Skill (Option)`.**
  "Aura" not "Aura'd"; "Reinforce (Dazed)".

## E. Active Effects

- **E1 — AEs fired via `apply_ae` set `transfer:false`;** only always-on passives
  use `transfer:true`.

- **E1a — A reaction's text says what the reaction DOES, in RAW's words — nothing
  else.** The carrier's description is what the player reads on the reaction card
  (hover). Write only the effect: *"Change the damage type to bolt. That damage
  ignores Resistances."* No conditions or exclusions (the row's gates enforce
  them), no other benefits of the same skill, no UI hints. *(Inner Wellspring.)*

- **E2 — `statuses` is decided by the AE's CLASS, not by "do I want an icon".**
  The corpus is emphatic: of 529 `transfer:true` AEs, **521 carry NO `statuses`**.
  - **Always-on passive (`transfer:true`, no duration, no reactionConfig) → OMIT
    `statuses`.** The token ring is signal-to-noise; a permanent part of the
    character's loadout must not claim an icon slot. *(Dodge, Adversity, Magical
    Artillery, "Air Pendant".)* The `changes[]` still apply — an icon is not what
    makes an AE work.
  - **Transient / director-applied (`transfer:false`) → REQUIRE a non-empty
    `statuses:["fud-<slug>"]`**, else no icon ring *and* no charges badge (E6
    depends on it). *(Reinforce (Dazed); Elemental Weapon (Fire).)*
  - Counter-case that still needs an icon despite being "passive": an AE that
    ARMS a reaction (Heart of Darkness Ready, Mercy's ready-charge) — the icon is
    how the player knows the reaction is loaded.

- **E3 — Buffs/debuffs self-tag `system.tags:["buff"|"debuff"]`, and the tag is
  load-bearing for FOUR consumers, not one.** Untagged = "Other" and therefore
  invisible to: (1) **cleanse removal** — `healing-cleanse.js` matches the
  cleansing *item* by name but decides WHAT to strip with
  `tags.includes("debuff")`; (2) the **`STATUS_COUNT` / `TARGET_STATUS_COUNT`**
  identifier family; (3) **`remove_tagged_ae`** rows, which filter on
  `system.tags`; (4) the **player HUD**, which is opt-in by tag. Ten modules read
  `system.tags` — treat it as API, not decoration.

- **E3a — NEVER hand-roll an AE named after a canonical condition; apply the hub's
  copy by name.** Canonical conditions live on the `Debuff` (`XVOWOq9oUmEECGrU`,
  51 effects) and `Buff` (`0rfKFWTyPt7TfUvl`, 6) hub items, already carrying the
  right tags. A locally-authored "Slow" / "Poisoned" / "Envenomed" AE looks
  identical on the token but is inert to every consumer in E3 — the player drinks
  a Super Tonic and the debuff stays. **Live backlog: 57 local copies of a hub
  condition currently carry no tags** (Flying ×17, Envenomed ×5, Bane ×3, and
  Jack's Snaring Arrow "Slow" / Burning Arrow "Burn" / Poison Arrow "Poisoned"),
  against only 14 tagged. If a genuinely new condition is needed, add it to the
  hub — don't fork it onto the skill.

- **E4 — Read actor stats with `${fetchFromParent('prop')}$`; read the bearing
  skill's SL with bare `${level}$`.** `target.X` / `ref()` / bare names are
  unreliable for actor props.

- **E5 — Limited-use behavior uses the existing `charges` / `chargesMax` /
  `chargeKey` + `consume_charge`,** never a per-skill counter prop. The AE
  auto-deletes at 0.

- **E6 — To SHOW a charge count on the token, rely on the AEM charges-badge —
  do NOT touch the `statuscounter` module.** `ActiveEffectManager-charges-badge.js`
  auto-renders `flags["fabula-ultima-companion"].charges` as a number in the
  **top-right** of the AE's token icon whenever `chargesMax !== 1` (hidden for
  `chargesMax === 1`, an on/off effect). So a count-carrying AE just needs
  `chargeKey` + `charges` + `chargesMax (>1 or unset)` **and** a non-empty
  `statuses` (E2 — no icon, no badge). Setting `flags.statuscounter.visible:true`
  renders a SECOND, duplicate badge in the **bottom-right** — never do this for a
  charge count. (The statuscounter module also resets its own flag to defaults
  inside preCreate, so seeding it via create data doesn't stick anyway.) Store a
  rolled/derived value as a charge with `apply_ae` + `ae_initial_charges: "<formula>"`
  (formulas allowed; reads chain VARs), then read it back as `AE_CHARGES_<NAME>`.
  *(Geist's Shadow Strike: roll d12 → apply "Shadow Strike" AE with
  `ae_initial_charges: "VAR_MIG_DIE"` → the roll shows top-right, read later as
  `AE_CHARGES_SHADOW_STRIKE`.)*

- **E7 — A targeting block that applies only SOMETIMES declares its exception as a
  second change row, never as engine code.** The target-side block vocabulary is
  `cannot_be_targeted_by: "melee|ranged|any"` (comma-list; the AE's NAME becomes the
  picker's `🚫 <reason>` label). Its conditional form adds
  `cannot_be_targeted_by_unless: "<formula>"`, evaluated against the **ATTACKER** at
  gate time — so "cannot be reached by melee **unless** the attacker is airborne too"
  is one authored row, not a new branch in `applyAttackRangeGate`.
  - Identifiers: the full skill-formula vocabulary resolved against the attacker,
    plus the injected `ATTACKER_IS_FLYING`, `CAN_REACH_FLYING`, `ATTACK_IS_MELEE`,
    `ATTACK_IS_RANGED`. The `formulas` audit parses this key, so a typo is caught
    offline — run it after authoring one.
  - ⚠ **It fails CLOSED**, unlike every other gate formula. An unparseable formula
    or an unknown identifier folds to 0, which RESTORES the block: the creature
    stays untargetable and your exception silently never grants. That is deliberate
    (a broken exception must not hand out reach), and it is why the audit matters
    here more than elsewhere — a working row and a dead row look identical in play.
  - The melee-vs-Flying rule uses this shape but is **synthesised by the engine**,
    not authored: it is universal, so a Flying AE needs no boilerplate and cannot
    forget it. Author the rows only for a NEW conditional-reach rule.

## F. Equipment / gear

- **F1 — Gear (weapon / armor / shield / accessory) NEVER carries
  `reaction_config_table` / `effect_table` on its own `system.props`.** Behavior
  lives on a carried `transfer:true` AE (the Ninja Log pattern) **or** a linked
  `_skill` (`system.container = <gearId>`). This holds for weapons too. Sheet
  editors are now visibility-gated off gear item types.

- **F2 — A weapon-scoped `_skill` row sets `reaction_requires_weapon_used:true`**
  so it fires only when that weapon is the acting one (covers the two-weapon and
  monster-attack cases; monsters are `isEquipped:false`).

- **F3 — Never call `reloadTemplate()` after `-=` prop deletions on a
  stored-props gear item** — it re-projects to template defaults and wipes stored
  props. The `-=` update alone removes the key cleanly.

- **F4 — A gear `_skill` is INERT until its container is EQUIPPED. Budget for
  this when you test, or you will misdiagnose a correct skill as broken.**
  `containerReactionInPlay` gates every `_skill` whose `system.container` is an
  `accessory` / `armor` / `shield` / `weapon` on that container's
  `isEquipped === true`. It fails OPEN for a missing/dangling container or a
  non-gear container, so ordinary skills are never gated — but a gear `_skill`
  sitting in a shared stash fires nothing at all. *(Dragonslayer Pendant: gate and
  effect both correct, `isEquipped:false` on the party stash, so zero observable
  behavior. It has to be moved onto a PC and equipped before it can be tested.)*
  Two documented bypasses: a WEAPON container that was the acting weapon counts as
  in-play even when `isEquipped` is false (NPC weapons are almost never flagged —
  this is what F2 rides on), and the item being unequipped counts as in-play for
  its own unequip trigger.

## G. Formulas & previews

- **G1 — In `deal_damage`, victim-relative ids (`MAX_HP` / `CUR_HP` / affinity)
  resolve against the TARGET; in `grant`, against the CASTER.** Preview must use
  the same resolver per kind, or the card shows one number and apply deals
  another. *(Flame Claw once previewed 22 and dealt 11.)*
  Exception: in a `grant`, `TARGET_*` ids (`TARGET_MAX_HP`, `TARGET_LEVEL`,
  `TARGET_AE_CHARGES_<NAME>`…) read EACH RECIPIENT, card and apply alike:
  `ceil(TARGET_MAX_HP * 0.03)` is 3% of the healed creature's own Max HP. Not on
  `target_ref: self`, where they stay the trigger's subject (use `MAX_HP` there).

- **G1b — "Becomes Vulnerable unless Immune or Absorbing" is
  `aeAffinityBreak("VU")`** on `affinity_N`, mode 5. A plain `VU` is cancelled by
  any RS the bearer gets, `aeAffinityStep("-1")` weakens IM / AB, and
  `aeAffinityCap("VU")` removes them. It is judged on the finished grade, so it
  also breaks an IM that another effect has lowered to RS or below.

- **G2 — Two formula evaluators exist** (BD = `skill-formulas.js`; passive AE =
  `oni.ReactionFormula`). Authoring a formula on the wrong side silently yields 0.

- **G3 — A targeting row's `count` is formula-aware; write `"SL"`, not a
  literal.** The same skill is copied onto several actors at different levels
  (Linked Invocation: Blanche SL 1, Chiyo SL 2, master SL 1), so a baked number
  is wrong for someone the moment anyone levels. Numeric strings still
  short-circuit, so existing literal rows are untouched — but new SL-scaled rows
  should never hard-code the author's own level. *(Potion Rain's `count: "2"` is
  the older baked style; it is correct only because SL is capped at 2.)*

- **G4 — "ignores Resistances" is `ignore_resistance`, NOT `crush`.** Crush steps
  affinity down exactly one rung (so it also weakens IM/AB) and skips DR; the
  spell text grants neither. The bypass family is a CLAMP to NE for everything up
  to the named rung, authored as an inherent `action_keywords` entry:
  `ignore_resistance` (RS→NE) · `ignore_immunity` (RS,IM→NE — Numen Attack's
  "…and Immunities") · `ignore_absorption`. VU is never touched. *(Iceberg. ~31
  other docs still promise this in text without the keyword.)*

- **G5 — A non-combat check bonus on gear is data, not a GM ruling.** "+1 to
  Checks involving stealth" = a `check_buff` row on a linked PASSIVE `_skill`
  (`system.container` = gear id), which the Check Requester folds into the roll.
  🚨 `check_buff_action` must match a token in **`CHECK_BUFF_OPTIONS`
  (`check-requester/cr-sidebar-button.js`)** EXACTLY — the join is a raw string
  compare, so `intimidate` vs `intimidation` silently never fires. Current
  tokens: `any · study · stealth · strength · mobility · intimidation ·
  tracking · lockpick`.

- **G6 — Pick the identifier that matches WHOSE side the trigger puts you on.**
  Three families exist because the obvious-looking one reads the wrong creature
  and returns a plausible 0 instead of erroring:
  - *"with a `<family>` weapon"* (an act) = **`USED_WEAPON_CATEGORY_IS_<X>`**,
    off `payload.weaponUuid`. `HAS_WEAPON_CATEGORY_<X>` is "owns one, equipped"
    — it also fires on a bow shot taken while a Flail sits in the other hand.
    *(Mistress Mask.)* `reaction_requires_weapon_used` can't substitute: it
    matches the CARRIER's own/container weapon, and an accessory has neither.
  - *"that victim was an ally/enemy"* = **`SUBJECT_IS_ALLY` / `_ENEMY` /
    `_NEUTRAL`**. `reaction_source` scopes the event SOURCE, and
    `reaction_action_target` asks about the whole target LIST — on a multi-victim
    action it stays true for every victim, so neither can scope a per-victim
    rider. Neutral (disposition 0) is neither ally nor enemy.
  - *"the creature attacking me"* on **`creature_targeted_by_action`** =
    **`ATTACKER_SPECIES_IS_<X>` / `ATTACKER_RANK_IS_<X>`**. On that trigger BOTH
    `sourceActorUuid` and `subjectActorUuid` are the REACTOR (see
    `TARGETED_PAYLOAD_KEYS`); the incoming creature is `attackerActorUuid`, and
    `target_ref: "trigger_attacker"` is how an effect row reaches it.
    `TARGET_SPECIES_IS_*` there reads the WEARER. *(Pantie.)* Its HP is
    **`ATTACKER_CURRENT_HP` / `ATTACKER_MAX_HP`**; compare HP percentages by
    cross-multiplying (`ATTACKER_CURRENT_HP * MAX_HP < CUR_HP * ATTACKER_MAX_HP`)
    so an unresolved creature (0/0) fails closed. *(Dullahan Armor.)*

- **G7 — "Once per target" is `reaction_max_per_round` + `reaction_max_scope`,
  not a bespoke ledger.** Scope selects the bucket the quota counts into:
  `round` (default, the classic cap) · `battle` · `target` (N per creature for
  the whole fight) · `target_round`. The counter keys on the OTHER party in the
  interaction — the subject, or the attacker when the subject is the reactor
  itself — so it behaves on both defender- and attacker-side triggers.
  *(Pantie: `1` + `target`.)* Note the built-in **Study** action still uses its
  own `studyLog` map on DirectorCombat; it needs the LIST of spent targets to
  grey out picker entries, not just a yes/no, so it has not been migrated.

- **G8 — "Until the end of the <window>" is an AE applied and removed on the two
  matching triggers**, not a duration mode — the AE duration model ticks in TURNS
  (`turnsRemaining`, at the applier's turn start) and cannot express a
  sub-turn window. Pair `creature_performs_action` → `apply_ae` with
  `creature_completes_action` → `apply_ae` + **`ae_duplicate_mode:
  "remove_per_caster"`**. Use the `_per_caster` variant, never plain `remove`:
  the plain one matches by NAME and would strip a same-named status some other
  source applied. *(Excaliblur: Blind on self + `action_targets` for one action.)*

## H. Engine philosophy

- **H1 — Prefer reusing / generalizing an existing primitive over a new narrow
  engine field.** Decision order: (1) existing effect_kind / AE / identifier via
  authoring alone; (2) generalize an existing mechanism by one knob; (3) last
  resort, a new field — and then grep EVERY seam that reads the concept (display
  headline AND mechanics AND downstream payload). *(Ripples' `element_override`
  had a second headline seam that silently diverged.)*

- **H2 — No-hardcode test:** if you can't build a similar skill without engine
  edits, build the declarative knob first. No per-skill custom JS, no engine
  branching on skill name / UUID.

- **H3 — Animation code frees what it creates.** A skill's `animation_script`, and
  any module code that draws, plays clips or schedules frames, must release every
  texture, video, ticker callback, timer and display object it makes, on every
  exit path (finished, errored, cancelled, scene change). Prefer the `oni` helpers
  (`oni.layer`, `oni.particles`, `oni.radialTexture` / `gradientTexture`,
  `oni.vfx` / `pxfx`): they clean up on `oni.dispose()`. A script's own
  `PIXI.Texture.from(<canvas|video>)` is swept after the run once nothing shows it
  (`pseudo-animation/texture-sweep.js`), **unless the script writes a
  `globalThis` / `window` store** (then nothing is swept; it must free its own) or
  carries `// oni:keep-textures`. Free child sprites' textures BEFORE destroying
  their container (a container destroy with `texture:false` leaves nothing to
  free). Check with the leak check, which also runs by itself at the end of a turn
  that edited animation code: `tools/snapshot-runner/checks/fx-leak.js` (README:
  `tools/snapshot-runner/README.md`). *(2026-11-12: sprite-shadow bakes, `oni`
  gradient textures, Soul Tithe fire, pose videos, the HUD curtain and Glacies
  Finis' ice videos all leaked per use.)*

## I. Process

- **I1 — RAW text comes from `reference/skills.json` first** — never re-grep the
  PDFs; surface any drift back into the JSON.

- **I2 — Author via a data migration** (idempotent, BD-tree, edit master → sync
  copies) or `CreateSkillFromSpec` — not the CSB UI.

- **I2a — When you CLONE a `_skill` and rewrite its tables, write the FULL key set
  for every row.** A CSB `update()` on `system.props.*_table` **deep-merges** into
  the source's rows, so any key you don't overwrite survives from whatever you
  cloned. This is silent and produces behavior nobody authored. *(Cloning Poisoned
  Dagger to build Frozen Envy leaked `condition_formula: "chance(50)"` onto the
  Slow row and a weapon-gate onto an accessory — cost a full rebuild.)* Safest
  shape: build the row object literally and assign the whole table, rather than
  patching row fields one at a time.

- **I3 — Add template columns before writing new props** (writes to undeclared
  columns are silently stripped): one line in `template-field-registry.js`, with
  the mandatory CSB version bump.

- **I3a — 🔍 REVIEW GATE 1: a second instance reads the authored change BEFORE
  the harness runs.** Spawn the `skill-reviewer` agent
  (`.claude/agents/skill-reviewer.md`) with `GATE: pre-test` and the list of
  documents/files touched. It reads the authored data against this guideline —
  carrier wiring, rows-not-props, no on-gear config, undeclared columns, the
  deep-merge full-key-set rule, AE change-key family, frozen `costOverride`,
  string `==`, blank `duration`, empty-string-vs-null.

  This gate exists because those failures are **silent at author time and
  invisible to the harness**: a write to an undeclared column reports success
  and vanishes; a leaked key from a cloned row produces behavior that runs
  perfectly and was never authored. A test cannot catch what it doesn't know to
  look for, so the read has to happen first, by someone who didn't write it.

  ⚠ The reviewer's tools read the **JSON export**, which is only as fresh as the
  last `world-export export` (game CLOSED). With the game open — the normal
  authoring state — pass that fact in the prompt so it uses
  `skill-claims render --live` and doesn't file a stale-export miss as a finding.

- **I4 — Verify with the director harness before asking for a playtest**
  (`runDirectorSkillCompute` / `runDirectorSkillSimulate`). Don't launch a combat
  for what the harness can model. **But know the harness's three blind spots — each
  one reports a WORKING skill as dead, which is the expensive direction of wrong:**
  - **Pre-resolve reactions must be explicitly accepted.** The arg is
    **`acceptReactions`** for BOTH entry points — verified 2026-09-22 against
    `_test-harness-director.js`: `runDirectorSkillSimulate` (:2375) reads
    `args.acceptReactions` at :2436, `runDirectorAttackSimulate` (:2901) reads
    it at :3005. Value: `true` = accept every candidate, or `["<carrierName>"]`
    to accept only some. Without it the `creature_will_deal_damage` row never
    dispatches and damage comes back identical whether the gate is true, false,
    or literally `1` — the whole Dragonslayer Pendant debugging pass.

    ⚠ **This bullet used to say `runDirectorSkillSimulate` takes `prePassives`.
    It does not, and never does now** — `prePassives` appears nowhere in module
    source, only in this doc and `rakshasa-design-proposal.md`. Anyone who
    followed the old advice passed an argument that is silently ignored, i.e.
    the doc warning about the trap WAS the trap. If you find a harness arg named
    in a doc but absent from the harness, trust the source.
  - **The result shape differs PER ENTRY POINT — and this bullet had it
    backwards.** Verified 2026-09-22 against the source:
    - `runDirectorSkillSimulate` returns a **top-level `res.actionResult`**
      (`_test-harness-director.js:2518`) and has **no `passes`**.
    - `runDirectorAttackSimulate` returns **`res.passes[]`** (:3122, two-weapon
      produces two) and has **no top-level `actionResult`**.

    Reading the wrong field yields `undefined`, "which looks exactly like the
    reaction didn't fire" — and until this correction the doc told skill authors
    to read `res.passes[0].actionResult` from the one function that does not
    have it. **Two of the three blind spots listed here were doc errors that
    produced the exact false negative they warned about.** When a harness
    contract matters, read the `return` statement, not this list.
  - **COMPUTE is thin for effect rows.** `deal_damage` / `grant` land in RESOLVE,
    so a COMPUTE-only run shows `damage: 0` for a skill that works. Use simulate
    for anything whose payload is an `effect_table` row.
  - **The bench dummy has real affinities.** `Test Target Enemy` is
    `affinity_2: "IM"` (air-IMMUNE) and `affinity_3: "VU"` (bolt). An air skill
    tested against it writes 0 and looks broken. Pick a neutral target (Fjord) or
    read the affinity before trusting the number.

  Corollary: when a skill measures identical WITH and WITHOUT the thing you added,
  suspect the harness before the data — neutralize the gate to a literal `1` and
  re-run. If it's *still* identical, the row never dispatched.

- **I4a — 🚨 A simulate that ERRORS OR TIMES OUT leaves the harness's write-capture
  prototype patches INSTALLED, and every write you make afterwards is silently
  swallowed.** `runDirectorSkillSimulate` patches Actor/Item/AE prototypes and
  restores them in its `finally`; a hang (see I4) never reaches it. Symptoms:
  `item.update()` returns success and changes nothing — not even a plain string
  field — and `toObject()` shows the OLD value, so it isn't a derived-projection
  problem. Cleanup deletes get captured too, so temp test docs appear to survive
  deletion. **Any read taken in this state is also untrustworthy** (an item count
  looked wrong to me until I re-read it on a clean client). **Recovery: kill and
  relaunch the client** — a fresh page is the only reliable reset. Kill the OLD hold
  client first; a second one cannot take the GM II seat while the first holds it
  (Playwright fails with "option being selected is not enabled").

- **I4b — 🔍 REVIEW GATE 2: the same agent reads the HARNESS OUTPUT after the
  run.** Spawn `skill-reviewer` with `GATE: post-test`, the raw harness result,
  and the diff. It is briefed to attack the claim "the test passed", not to
  confirm it.

  The governing failure is that **a harness that omits a payload field fails
  PERMISSIVE** — a rig that never set `skillDuration` let an
  instantaneous-only gate PASS a Scene spell it refused in actual play. Green
  meant "the gate never saw the field", and nothing in the output said so. So
  the reviewer's first question is always *did the harness supply the field the
  gate reads*, followed by *could this test have failed at all* — if the result
  is identical with and without the change, the row probably never dispatched
  (I4). It also re-checks the blind spots in I4/I4a that turn a working skill
  into a false negative, and confirms the observed writes match the RAW text —
  a skill can pass every mechanical check and still do the wrong thing.

- **I4c — Findings are BLOCKING.** Work is not "done" until every finding is
  fixed or **waived out loud to the user with a reason**. Never silently drop
  one. This matches how `world-export`'s removal warnings already gate a push:
  the point of a tripwire is that clearing it is a decision someone made on the
  record. The reviewer is read-only — it files, the author fixes.

- **I5 — Set `level:1`, an explicit `max_level`, and `isHeroic:true` for
  heroics** — never rely on template defaults.

- **I6 — Share by pushing world data on the USER's call, not via migrations;** run
  `world-export report` before any `worlds/` commit.

---

## J. Known open violations (audited 2026-08-02)

Kept visible so nobody "discovers" these as new bugs, and so a rule isn't assumed
100% enforced when it isn't. Each is a migration, not a rule change.

| Rule | Count | What |
|------|-------|------|
| **E3a / E3** | **57** | Local copies of a hub condition with NO tags — invisible to cleanse, `STATUS_COUNT`, `remove_tagged_ae`, HUD. Worst: Flying ×17, Envenomed ×5. Jack's Snaring Arrow "Slow", Burning Arrow "Burn", Poison Arrow "Poisoned" are all uncleansable. **Highest-value fix in this table** — it silently breaks a player-facing promise (drink a Super Tonic, keep the debuff). |
| **A1** | 7 | `post_damage_effect_ref` still in use (Drain Spirit ×5, Fling, Muleta). Still honored by the engine; migrating means moving to a reaction row + re-verifying. |
| **F1** | 1 | `Centimare :: Poisoned Dagger` (weapon) still carries `reaction_config_table` + `effect_table` on its own props. The last of the three known non-PC weapons. |

**Dragonslayer Pendant is NOT a violation — it works.** Proven 2026-08-04 with the
fixed harness: equipped on a PC, vs `⭐️ Fafnir` (`subtype_list: DRAGON`) the row is
accepted and damage goes 27 → **40** (27 × 1.5 = 40.5, floored); vs a GORGER control
the `TARGET_SUBTYPE_IS_DRAGON` gate rejects it and damage stays 27. It had looked
inert for two reasons, neither of them the data: the harness needed `acceptReactions`
(I4), and the stash copy is `isEquipped: false` (F4).
| **B1** | ~~1~~ **FIXED** | `Zarg :: See you later` — **confirmed** double-charge, now repaired. See the worked example below. |

Re-run the audit by walking `_authored-export` for these four shapes; it needs no
running game.

### Worked example — the B1 double-charge, and why the fix wasn't "delete one line"

`See you later` (1 FP, leave the battle) carried BOTH `cost: "1 Fabula Point"` and a
chain `syl_cost: consume_resource fp 1`. Proven live, not inferred:
`parseSkillCost("1 Fabula Point")` → `[{resource:"fp", amount:1}]` → `resolveCost` →
`Map{fp→1}` → `computeEffectiveCost` → `{fp:1}` — which is exactly the map
`state-handlers.js` hands to `debitCost` at RESOLVE. `"fabula point"` is a registered
alias, so the card path debits it; the chain then debited a second time.

**The abort path was worse than the overcharge.** Resolve order is *1. debit cost →
2. fire `on_activate`*, and `syl_cost` carried `on_empty: "abort"`. So a character
holding exactly 1 FP paid the native cost (1 → 0), then the chain's consume found an
empty pool and aborted — `syl_leave` never ran. **They spent their Fabula Point and
stayed in combat.** With the confirm living *inside* the chain, cancelling also
charged, because the debit had already happened at step 1.

**Fix (all three parts were needed):**
1. `pre_activate_effect_ref: "syl_confirm"` — the gate moves BEFORE the card, where a
   cancel is "back to Action Menu (nothing spent)" and no card is ever built.
2. `syl_root.chain_steps` → `"syl_leave"` only.
3. Delete the `syl_cost` row — the native `cost` is now the single source (B1).

Generalise: **when a skill's cost is flat, keep the legacy `cost` string and put any
confirmation in `pre_activate`.** Putting a confirm inside the on_activate chain is
always wrong for a costed skill, because the debit precedes the chain.


---

## From CLAUDE.md (moved 2026-12-13)

### Review-gate rules and history (moved from CLAUDE.md)

Authoring a skill or gear item is **not** author -> test -> report. A second Claude instance (`Agent(subagent_type: "skill-reviewer")`, brief in `.claude/agents/skill-reviewer.md`) reads the work at two points; the author spawns it, the user should never have to ask:

1. **Before the headless test** - `GATE: pre-test` + the touched documents. Catches what a harness structurally cannot: undeclared template columns (writes report success and vanish), keys leaked by a `*_table` deep-merge, the wrong AE change-key family.
2. **After the headless test** - `GATE: post-test`, given the raw harness output. It attacks the claim that the run proved anything. A harness missing a payload field **fails permissive** - an absent `skillDuration` once made an instantaneous-only gate pass a Scene spell it refused in play.

Findings are **BLOCKING**: fix each one, or waive it to the user out loud with a reason; never drop one silently. The reviewer is read-only - it files, the author fixes. See also sections I3a / I4b / I4c.

**Decide the gates at the START of the pass, in writing.** "Is this authoring or a data migration?" is a real question: a bulk `duration` fill or a tag migration touches skill CONTENT but none of the failure modes the reviewer targets (undeclared columns, `*_table` deep-merge leakage, wrong AE change-key family), so skipping can be correct. Skipping *silently* is not: a waiver is only a waiver if the user hears it. Measured 2026-08-10 - 44 duration writes + 24 tag writes shipped with the gates skipped on an unstated judgement call.
