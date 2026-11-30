# Fey Wanderer update (v1.0.716, 2026-11-30)

From player feedback. User approved the design and the push on 2026-11-30.

## What changed

- **Fairy:** HP 【5 + level】 → 【40 + ½ level】 (64 at Lv 48). Takes 50% damage from multi-target attacks.
- **Fairy's Sacrifice (3-piece):**
  - Saves party members only. Companions and guests no longer carry the save.
  - One save per scene, even if one attack would KO two allies (it saved both and healed twice before).
  - Works if the same attack also fells the Fairy, whatever the target order.
  - The heal skips creatures that healing hurts (Undead, Zombie).
- **Fey Regen (Earring):** 10 → 【5 + ¼ level】 (17 at Lv 48).
- **Text:** Fey Light "lowest HP" → "lowest HP %", which is what it always picked. Its heal is unchanged.

## Engine

- `consume_shared` on an incoming `adjust_damage` row: spending the save drops every other bearer's copy at once (`skill-effects.js`).
- `damageResolveLast` effect flag: that creature's damage is written after the action's other targets (`resolveLastOrder`, used by the RESOLVE loop and `deal_damage`). Carried by Fairy Presence.
- `HEAL_REVERSED` identifier: 1 on Undead / Zombie.
- `ACTION_TARGET_COUNT` also reads `targetTokenUuids`, so it works on `creature_targeted_by_action` (it read 0 there). No authored row on that trigger used it.

## Data

Migration `2026-11-30-fey-wanderer-update`: world items, actor copies, the Fairy actor. Idempotent.

## Tests

- `tools/snapshot-runner/checks/fey-wanderer-update.js`: 10/10, with a real all-enemies spell.
- `deferred-followups.test.mjs`: 86/86. Every other battle-director unit test matches main.

## Not a bug

The save's heal already used the wearer's level (baked when the aura is applied).

## Owed

- Server restart + GM boot (runs the migration), then one whole-world commit.
- Real-table look at the 3-piece. Hina wears only 2 pieces today.
- Open question: Fey Light can still pick an Undead ally and hurt it.

## Follow-up (v1.0.717, 2026-12-01)

- **Fairy:** HP 【40 + ½ level】 → 【20 + ½ level】 (44 at Lv 48); the 50% from multi-target attacks stays.
- **Fey Light:** its automatic pick skips allies that healing hurts (Undead, Zombie). Players can still heal them on purpose. AI-chosen actions (Kalina's Remedy) already skipped them.
- **Fey Regen:** stays at 【5 + ¼ level】.
- Migration `2026-12-01-fey-wanderer-tuning`. The check is now 11/11. Slot 1 patched.
- Known, unchanged: the live sim's stand-in players can still use a Remedy on an undead ally. Test tool only.
