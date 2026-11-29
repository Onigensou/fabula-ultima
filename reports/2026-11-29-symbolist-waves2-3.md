# Symbolist waves 2 and 3 (2026-11-29)

The other 15 symbols, and Personal Touch, Magic Symbols, Mirage, Arcane Mark, Clean Slate and Rune Bearer (High Fantasy Atlas p.147-159). Ritual Seal and Symbolic Connection stay narrative. Rules text is not touched.

## How each works
| Symbol / skill | Where |
|---|---|
| Binding, Despair, Flux, Protection, Weakness | changes on the symbol's effect. New helper `aeAttrCap("dex_base")`; Weakness is a reduction of -5 and never turns a no-damage hit into damage |
| Enmity | `getTargetSideForcedInclude`: attacks and offensive spells, any range, only in Crisis |
| Growth | `target-survey.js`: a spell's "Up to three" reads four |
| Sorcery | part of the spell's total cost at TARGET (minimum 5) |
| Revenge | code: bearers are noted before the action, so a killing hit pays too |
| Prosperity | the invoke payments (battle, Check Requester, contests, check roller): not every Fabula Point spent |
| Rebellion | contest HUD: any doubles crit while a Villain is in the battle (or on the active scene) |
| Destiny | reaction rows on the Symbolist's own item; Checks of actions only |
| Elements | card offer routed to the Symbolist, who pays a third of the total shown on the card |
| Creation | asked when IP is spent in a conflict; IP gates let a bearer through |
| Sacrifice | asked last, after every other damage reaction; the same amount lands on the Symbolist (no affinity, no reduction; Shield still absorbs) |
| Personal Touch | +SL damage on a foe, +SL recovery on an ally, never the other way |
| Magic Symbols | the Spell list of an ally who bears a symbol; spent when the spell goes off; cap checked again with the real targets |
| Arcane Mark | `roll.anyDoubles` rides the roll, so rerolls keep it; the next offensive spell spends the mark |
| Clean Slate | 5 MP per creature; new effect kind `remove_scene_spells` |
| Rune Bearer | own slot (`flags.symbol.slot`), asleep while the armor is off |
| Mirage | Ritualism from the item |

## Also changed
- A player's client has no director: `inBattle()` (HUD up) gates what a player may be offered, `battleRunning()` what the GM's client does.
- A reaction row may word its own card: `reaction_when_text`, `reaction_cost_text`. A yes / no prompt shows its question on the drawer's page.
- A spell that only fits with Sorcery's discount stays pickable while a bearer is on the field; TARGET charges the real total.
- `deriveCheck` has `anyDoubles`. `resolveIncomingReduction` returns 0 for a 0-damage hit with a negative reduction.
- `promptOwnerOptIn` (skill-effects): a yes / no put to one creature's player.

## Tests
- Runner checks `tools/snapshot-runner/checks/symbolist-w2.js, w2b, w2c, w3, w3b, w4`: every symbol and skill, Growth's count, Rebellion's critical, a free attack that misses, copies on two enemies hit.
- Compute: 713 of 713 identical with v1.0.708 loaded (the runner, not `skill-regression check --code`, which ignores the branch). Simulate: 703 of 713 (main against itself 706); the rest are timeouts and random picks.
- First boot on a copy of the world: the three migrations ran, a second run changed nothing.
- **Two real clients** (GM + a player as Zarg, copy of the world): picker with texts and the true cost, plate slots, destroying from the plate, the limit prompt, the Sacrifice prompt, the Creation prompt on a Remedy at 0 IP, Elements offered on Hina's spell (Zarg paid 16 MP, Ice became Fire), Magic Symbols (Zarg cast Hina's Iceberg, the symbol was spent), Forbiddance (Objective).
- GPU playback of every new move type: 57-59 fps, lengths within about 130 ms of plan.
- Not tested: the contest HUD with a Rebellion bearer in a real contest (its critical rule is), and a Growth cast on four real targets.
- A Keren / Numen fight that did not finish within 150 s in the runner is only long: it was still acting normally when the timer ended.

## Differences from the mockup
- Enmity's red tug on each enemy is not played. Moments play without the stand-in attacks and numbers.
- A creature that casts on itself is not wiped in Clean Slate's picture when others are targeted too (the effect works).
- Weakness and Protection answer with the damage number, not before the blow.

## Needs
Clip upload to Forge before this ships (see the list in `tools/move-engine/out/symbolist-forge-files.json`).
