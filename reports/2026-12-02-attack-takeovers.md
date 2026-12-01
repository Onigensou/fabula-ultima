# Attack takeovers: one attack, one run-up (Weaponmaster + Sharpshooter, wave 1)

For: sarunphat. Touches `director-animation.js`, `state-handlers.js`, `skill-effects.js`, `skill-formulas.js`,
`compose-action.js`, one data migration, and a new generated animation module.

## What was wrong
- A skill accepted on an Attack (Bone Crusher, Warning Shot, Barrage, …) played its own animation before or after
  the weapon's, so one attack could run up to the target twice.
- Counterattack, Bladestorm, Breach, Tempest Strike, Crossfire and Hawkeye had no animation of their own.
- Tempest Strike was text only. Crossfire still cost the v1.0 amount.

## What changed for the table
- **The rule (approved by the user):** an accepted move REPLACES the weapon's attack animation. Slots play in order:
  wind-up (Counterattack, Hawkeye snap shot, Bladestorm, Barrage), then strike (Breach > Bone Crusher / Warning Shot >
  Tempest Strike, by this fixed list, never click order). In the same slot the winner plays; the other shows only its
  impact effect after the hit. Crossfire takes over the whole attack (the enemy's shot is stopped in the air).
- Bone Crusher, Breach and Warning Shot with nothing hit: the normal attack plays and misses. Bladestorm, Barrage
  and Tempest Strike still play and show MISS.
- Chain weapons and weapons with their own animation script (Gunblade, Lunar Bow) keep theirs; the move shows only
  its impact effect.
- **Tempest Strike** is automated: + the weapon's Multi to Accuracy, 5 extra damage, 5 more against one target
  (v1.1 text, numbers from the Jan 2025 playtest).
- **Crossfire** costs 5 + the Result. **Bladestorm** (house rule): one additional creature, no Multi cap; not
  offered on a Breach attack (nor is Bone Crusher).
- **Hawkeye**: "Take aim" plays its own show; the free attack is limited to a bow or firearm.

## Code (branch feat/base-skills)
- `battle-director/attack-takeover-rules.js` (pure) + `attack-takeover-rules.test.mjs` (22 tests): reads the
  item flag `flags.fabula-ultima-companion.attackTakeover` = `{ slot, move, rank, takes, refs, fallback,
  needsHit, needsTake, single, range }` and plans the attack.
  Menu picks are matched by the option's **display label** (that is what `chosenMenuPicks` holds), through the item's
  own `menu_option_refs`, not by position: a menu hides options that do not apply.
- `battle-director/attack-takeover.js`: `resolveAttackTakeover(ar)` (asked by `resolveAnimationSpec` before the
  weapon's default), `playAnimationVerdict` (a move's own `play_animation` row skips when it already played as the
  attack), `impactSpec` / `soloSpec`, `noteTakeover`.
- `battle-director/attack-takeover-anims.js` is GENERATED (`node tools/move-engine/build/core-martial-anims.js`) from
  the approved mockup moves in `tools/move-engine/moves/core-martial/`. It is a module file, not item data: one
  166 KB copy instead of one per skill copy (world payload). 14 new clip files on Forge under
  `Animation/pixelfx/` (`pxfx_bb_*`).
- `state-handlers.js`: target-adding moves (Barrage, Bladestorm) ride on `ar.acceptedAddTargets` (they stay off
  `acceptedCardReactions`, so RESOLVE does not fire them twice); a free attack's grant carries `sourceTrigger`
  (Counterattack: hit or missed); an interrupt plays from the interrupter.
- `skill-formulas.js`: new identifier `ATTACK_MULTI` (the acting weapon's own Multi from its targeting text; targets
  a reaction adds do not count). Added to the condition builder and `docs/reaction-config-schema.md`.
- `compose-action.js`: `free_weapon_range` may be a category list (`"bow,firearm"`).
- Migration `2026-12-02-attack-takeovers`: flags on every copy of the nine skills (world, class sheets, actors,
  unlinked tokens), the rows above, Barrage / Warning Shot old scripts cleared. Updates only, no deletes. Idempotent.

## Checked
- Throwaway-world sim battles through the real FSM: each move alone, the combinations, a miss, a crit, Breach's three
  options, Counterattack after a hit and after a miss on an enemy turn, Crossfire on an enemy's shot (Result 9 → 14
  MP), Hawkeye aim and snap, a Chain weapon (Tommy Gun) and Gunblade (impact only). One animation per attack in all.
- Game renderer (GPU), all 14 plays: 55-59 fps, no errors, every battler back home. Same beats and hit moments as the
  approved mockup. Unavoidable difference: no camera push on Breach / Tempest Strike (the board never takes the
  camera).
- skill-regression A/B over the roster (compute): no behaviour change. Parity audit: same 5 missing fields as main.

## Known
- Bladestorm and Barrage carry the target add on `acceptedAddTargets`; anything else reading "what was accepted on
  this card" will not see them there (same as before).
- `remotePick`-style overlap is not touched.
