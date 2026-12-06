# Gear skill levels: one rule, every item migrated (v1.0.747 – v1.0.750)

For: sarunphat. Touches the AE gate (`syntaxExtender-conditionalChangeGate.js`), `skill-formulas.js`,
`reaction-system/formula-evaluator.js`, `skill-effects.js`, `skill-picker.js`, `symbols.js`,
`party-menu-core.js`, `travel-roll-api.js`, `passive-modifier-engine.js`, the level-up system, and world data
(every gear item that holds a skill). Also one Batch B change in `director-combat.js` (last section).

## The rule (host decision, 12-06)
A skill's level = the character's **learned** level (their own, uncontained copy; 0 if never learned) **+ every
worn item's "+N"**. Several items stack (Defensive Mastery 2 + 1 + 1 + 1 = 5) and may pass the max. An item
that "grants Sonic Blow" is just "+1 Sonic Blow" on a character at 0. Only **one** copy of a skill is ever
active (menu entry, reaction card): the learned one, else the first worn gear copy.

## How an item states it (data)
- The skill copy inside the gear (`system.container` = gear id) is a **vehicle at level `"0"`**: usable, a
  menu entry, a reaction card. Its own level is never an amount.
- The amount is ONE effect on the gear, `"<Skill> SL+N"`: `transfer: true`, ADD
  `flags.fabula-ultima-companion.skill_level_bonus_<slug>` = `${isEquipped ? N : 0}$`, flags
  `fabula-ultima-companion.hidden: true` (no party Status page row) + `gearSkillGrant: true`.
  Slug = lowercase, non-alphanumerics → `_` (the gate's `skillLevelSlug`).
- An unworn item's own copy reads its "+N" as if worn (previews, Versatile use from the bag, its own unequip
  trigger). Only worn items add to other copies.
- **Authoring new gear:** add both, or the skill adds nothing. Shape: `grantEffect` in
  `tools/safe-edit/bin/_gear-sl-migrate-1206.js`.
- **Guard:** `node tools/safe-edit/bin/check-gear-skill-grants.js` (world Items, actors, token deltas, save
  slots; reads copies, safe with the game open). Exit 1 lists any copy whose gear has no "+N" or whose level
  is not `"0"`. Today: 474 copies, 0 findings.

## Code
- **AE gate:** `skillLevelParts(actor, item)` → `{ base, bonus, sources, gear }` is the one rule;
  `isActiveSkillCopy(actor, item)` picks the active copy. Both on
  `FUCompanion.api.activeEffectConditionalGate`. The passive `${level}$` boost uses it too.
- **`scripts/shared/skill-level.js`** (new): `skillLevelOf(actor, item, { blankAs, zeroAsBlank, floor })`,
  `skillLevelParts`, `isActiveSkillCopy`, `skillSlug` for ES code. Outside Foundry it falls back to stored level
  + flags.
- **Readers switched to it:** `SL`, `SUMMONER_SKILL_LEVEL`, `SL_<NAME>` (skill-formulas); reaction `SL`
  (formula-evaluator); `containerReactionInPlay` + `quickSummonMods` (skill-effects); the picker shows one
  entry per name; party menu `skillLevelView` (level + "▲ item +N"); symbols; travel rolls;
  `getSkillLevelOnOwner`.
- **Level-up (v1.0.747):** `indexActorSkills(actor, { excludeContained = true })`: spend, refund and picks see
  only the character's own skills; `heroicSlots` and unlearn pass `{ excludeContained: false }` to report or
  refuse gear copies (`heroic_from_gear`).
- **Part 3 (v1.0.750):** the transitional read of a stored copy's level as an item's amount is gone.

## Data (world + save slots)
- `1c8666e1`: 336 hidden "+1" effects added, 339 copies set to `"0"` (world Items folder + 24 actors). Five
  items already had their "+N" (Matador Cape ×2, Andvaranaut, Merchant Robe, Merchant Cart). The cape had
  both, so Blanche's Provoke was 2: now 1.
- `e5a2e054`: the Adept Fire Wand master held Ignis Alta twice; the duplicate is removed (`--no-verify`, the
  one intended removal).
- Host save slots 1 and 3 patched the same way (slot 1 load-tested on a Planning World copy).
- Visible change for players: gear-only abilities that had a blank level now read 1 in reaction SL, the party
  menu and `SL_<NAME>` (they read 0). Battle SL, stats, Status page and skill menus: no change.

## Checks (snapshot runner)
`tools/snapshot-runner/checks/`: `skill-level-golden.js` + `-diff.cjs` (every actor's skill levels, menus,
Status rows, gear copies' own fields: before/after diff), `gear-sl-scenarios.js` (14), `gear-skill-edges.js`
(9), `gear-skill-dedupe.js` (7). Build a fresh snapshot first (`read-world.mjs`, `build-snapshot.mjs`): older
snapshots hold pre-migration items.

## Noticed, not changed
`SL_<NAME>` matches `wantedLower` against item names, so a skill whose name has `(…)` or `'` (e.g.
"Psychic Dagger (gear skill)", "Apple o' Archer") is never found and reads 0. This predates this work. Your
call whether names should be normalized like the slug.

## Also: Batch B (v1.0.746), your `director-combat.js`
`ae1814b0` + `201f22eb`: a field object's turn is free (its side keeps the slot): `nextTurn` passes
`_advanceSide({ freeTurn })`. Detonate removes the Fist mid-turn, so `current` was null by then;
`removeCombatantById` / `removeCombatant` now set `_removedCurrentWasFieldObject` (via `_noteRemovedCurrent`),
which `nextTurn` reads and clears up front.

## Notes
