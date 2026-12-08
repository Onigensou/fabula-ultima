# Dragon's Gate — first playable build spec (2026-12-09)

Source of truth: design page https://claude.ai/artifact/97MWQ3Bhgj81yhm81yrrNb (round 23, live 1796754078-f381),
paper model `class-design/dragons-gate/sim17.js` + round edits (build21-23.cjs).
User go-ahead 12-09: build it now; goal = the fight's mechanics working (Conflict Event rules).
Numbers are ROUGH (playtest + tuning later). Battlemap and sprite are PLACEHOLDERS (real art later).

## The boss
- Name Dragon's Gate. Elite, 2 activations a round. CONSTRUCT, sub-type DRAGON, attribute EARTH.
- HP 1000, MP 100, DEF 13, MDEF 12. Checks 【MIG + WLP】 +6 (DEX d8, INS d6, MIG d12, WLP d10).
- Affinity: VU Air, RS Earth, IM Poison. Weapon efficiency: Heavy 150, Dagger 75.
- Immune: Charmed, Doomed, Grappled, Burn, Poisoned, Envenomed.
- Can target Flying.

## Moves (Genshin-style text, as on the page)
| Move | Type | Target | Check | Text |
|---|---|---|---|---|
| Gate Fang | Attack | one in Front | vs DEF | Deals 【HR + 100】 Physical damage. |
| Kiln Breath | Skill | Multi (3), Front | vs MDEF | Deals 【HR + 80】 Fire damage. |
| Hinge Lash | Attack | one Behind | vs DEF | Deals 【HR + 52】 Physical damage. 50% chance to inflict Confused. |
| Rubble Spit | Skill | one, Front or Behind | vs MDEF | Deals 【HR + 48】 Earth damage. 30% chance to inflict Stunned. |
| Gate Crash | Overdrive | everyone in Front | accuracy vs MDEF | When the Overdrive bar is full, rushes forward and deals 【HR + 205】 Physical damage to everyone in Front. Crush. Free Action. The bar fills over 3 rounds, cannot be broken, and refills after use. |
| Back Plating | Passive | — | — | Takes 50% less damage from creatures Behind it. |

## Enemy AI pattern (not shown to players)
- Activation 1 = face (acts on the Front), activation 2 = tail (acts Behind). A face with nobody on its side skips.
- Face: Kiln Breath when 2+ heroes are in Front, once per round; otherwise Gate Fang.
- Tail: Hinge Lash or Rubble Spit, 50/50 (Spit may pick a hero on either side).
- About-Face: at the start of round 4, then every 3 rounds, it turns around; Front and Behind swap (nobody moves).

## Conflict Event rules (the fight's rules panel)
- Sides: every creature is Front or Behind (an Active Effect, visible as a status chip). The Gate is on both.
- Between You and Them: creatures can only target their own side and Dragon's Gate.
- Cross the Hall (unique Objective, costs the action): move to the other side. Custom Objective withheld.
- Start: heroes split 2/2 at random. Front = the normal party side (right); Behind = the left (enemy zone).

## Not in this build
Wider-hall camera (version C), real art, parked moves (Stone Grip, Endless Hall, Hammering Knock, Keystone Howl).
