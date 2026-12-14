# Core class sheets: five text-only Heroics automated

For: sarunphat. Touches `state-handlers.js` (the `creature_completes_attack` payload), `skill-formulas.js` (one
identifier), the attack-mode code for Spider's Web (`snapshot.js`, `weapon-mode-picker.js`, `compose-action.js`,
`weighted-rules.js`), `keyword-registry.js` + `skill-picker.js` (two keywords, one charge label), and one data
migration (`2026-12-14-hfa-heroics`).

## What was wrong
The Core Rulebook class sheets were held back by shared Heroics that are still text only. They come from the
High Fantasy Atlas (Pulverizing Strike, Rising Tide, Spider's Web) and the Dark Fantasy Atlas (Harvester, Weak Point),
not from the core book itself. A player who picked one at level-up got nothing in play. Every class-sheet copy counted
too: Fury, Loremaster, Sharpshooter, Wayfarer and Weaponmaster had nothing else missing.

## What changed for the table
- **Harvester** (Loremaster / Slayer / Wayfarer): after an attack whose Accuracy Check is a critical success, pick
  yourself or an ally missing IP: they recover 1 IP.
- **Pulverizing Strike** (Darkblade / Fury / Weaponmaster): Breach with a melee heavy weapon deals the High Roll plus
  every extra damage (Breach's own third option too) instead of nothing. The weapon's own damage is ignored. Always on
  (the book says "may"; it can only help).
- **Rising Tide** (Fury / Weaponmaster): a melee attack with a brawling weapon (or unarmed), with no martial armor and
  no shield, gains 1 **Bravery Point**, hit or miss. Brawling melee attacks deal extra damage equal to your Bravery
  Points. With 5 or more at the end of your turn, or at the end of the conflict, they are all spent: recover 10 HP and
  10 MP. Bravery Points show on the HUD like Collected Souls and reset when a conflict starts.
- **Spider's Web** (Weaponmaster): with one melee flail and no other weapon, Attack offers "Spider's Web": two attacks,
  same or different targets, each with its own check; High Roll 0 for damage, no multi.
- **Weak Point** (Sharpshooter / Slayer): on a ranged hit you may spend 10 MP to mark the target until the conflict
  ends. The next ally (you included) who hits it may spend 10 MP: 15 extra damage (25 if the Sharpshooter is level 40
  or higher) and Dazed, Shaken, Slow or Weak, their choice. The mark is then gone.

## Code
- `state-handlers.js`: the `creature_completes_attack` payload now carries the attack's check (`total`, `hr`, `isCrit`,
  `isFumble`) and `weaponType` / `weaponRange`, so an "after you attack" row reads `ATTACK_IS_CRIT` and
  `ATTACK_IS_MELEE` like the per-target rows. `creature_critical_hit` is not a Battle Director trigger (only the legacy
  F5 recovery path emits it), so Harvester hooks the end of the attack: once per check, not once per target.
- `skill-formulas.js`: `USED_WEAPON_DAMAGE_BONUS` = the swung weapon's own `damage_bonus`.
- Pulverizing Strike: a nullify op (Breach's multiply 0) discards every other outgoing op (`effectiveDamageOps`), so
  Breach's `br_nullify` row gets a skip condition `(HAS_SKILL_PULVERIZING_STRIKE * ATTACK_IS_MELEE *
  USED_WEAPON_CATEGORY_IS_HEAVY) == 0`, and Pulverizing Strike subtracts `USED_WEAPON_DAMAGE_BONUS`. Breach copies
  without that row are left alone.
- Weak Point: the cash-in belongs to whoever hits, so it lives on a hidden AE ("Weak Point Spotter", and a "(Lv 40)"
  twin worth 25) that the Sharpshooter's mark hands to every ally. Its own reactionConfig asks the attacker, the
  attacker pays.
- Spider's Web: AE flag `flailTwinAttack` on the skill (transferred) + attack mode `two-weapon-flail` (details below).
- Migration `2026-12-14-hfa-heroics`: every copy of the five skills (world, class sheets, actors, unlinked tokens) +
  Breach's nullify condition + two keyword journals (Bravery Point, Weak Point). Updates and creates only. Idempotent.

## Checked
Snapshot runner, real fight flow (`tools/snapshot-runner/checks/hfa-heroics.js`, snapshot snap-hfa):
- Migration: Harvester 4 copies, Pulverizing Strike 4, Breach 3 (only copies that had br_nullify), Rising Tide 3, Spider's Web 3, Weak Point 4; both keyword journals made. A second run changes nothing.
- Harvester: a critical hit gives 1 IP to the picked ally (3 → 4 → 5 over two crits). A normal hit gives none.
- Pulverizing Strike: with a heavy weapon, Breach deals HR only (9, the +10 weapon bonus removed). Without the Heroic: 0. With a sword: 0.
- Rising Tide: points go 1, 2, 3, 4, 5, then spent (+10 HP, +10 MP), then 1. Damage rises 12 → 13 → 14. A miss still earns a point. With martial armor: no points.
- Weak Point: a ranged hit pays 10 MP and marks the target. The next hit pays 10 MP for +25 damage (level 50), applies the status picked (Dazed), and removes the mark. A melee hit is not offered.
- Spider's Web: a single flail makes two separate attacks (5 + 5 with Razor Whip).
- Spider's Web unit tests: weighted-rules.test.mjs 73 pass. Of the 109 Battle Director test files, the 8 that fail already failed before this change.

## Known
- Weak Point: a hit that does not cash the mark in leaves it in place (the book says the next hit uses it up).
- Harvester covers attacks only; a non-attack Accuracy Check (rare) does not restore IP.
- Rising Tide: Bravery Points left over when a conflict ends without `conflict_end` (a flee) are reset at the next
  conflict's start, without the recovery.
- Book text is untouched. The world's Rising Tide text says "At the end of your turn" where the High Fantasy Atlas says
  "At the end of each scene"; the automation follows the book.
