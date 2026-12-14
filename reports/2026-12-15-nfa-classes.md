# Natural Fantasy Atlas classes: Floralist, Invoker, Merchant (v1.0.806, 2026-12-15)

Plan and review page: https://claude.ai/artifact/AH9w3VgMEHnmisSMK2QWL4 (rounds r1 to r8, everything approved).
The user approved the overnight build up to the push ("approve all plans, no-verify if needed").

## Floralist
- **Chloromancy** (renamed from the sheet's "Chrolomancy").
  - An action for 20 MP, available while the garden is empty.
  - Opens the Garden panel: click a seed then Plant, click the plot, Tab + Enter, or drag it onto the plot.
- **Growth Clock** (scripts/floralist/floralist-garden.js):
  - At turn end it fills 1 section, then the seed's row for exactly that many sections applies.
  - At 4 sections the seed leaves and the Clock empties.
  - The garden clears at battle end.
  - Seed rows ask on the panel when they need a pick: a damage type, a foe, or a Player Character.
- **Seed effects:**
  - Auras: Resistance on yourself, then on the party at T2+.
  - Lotus / Protea: Immunity, then a die step.
  - Wardwattle: a counter-lash.
  - Hookleaf: poison retype plus the first-hit bite.
  - Status seeds: one foe, then every foe, then damage to the afflicted.
  - Heal / cure.
  - Hermit Iris: a study.
  - Gazalia: IP.
  - Wrathful Carnation: an uproot ask, and Provoked when it leaves.
- **Graft:** an action available with a seed planted and 1+ sections filled. It swaps the seed and the Clock stays.
- **Skills that react when a seed leaves:**
  - Tree of Life (heals one creature in Crisis).
  - Greater Chloromancy (20 MP to replay one of the seed's rows, once per turn).
  - Battle Gardening (a free attack or spell right after planting; High Roll counts as 0).
  - Green Thumb (+1 / -1 fill, once until the Clock empties; magiseed damage ignores Resistances).
- **Verdant Sway:** grants the Ritualism discipline.
- **Magiseeds:**
  - The 20 seeds become skill_type "Magiseed".
  - Level Up asks which seed each Chloromancy level discovers (`levelup-choices` "chloromancy").
  - Arctic Narcissus gets its own icon from the Flower library.
- **Brambleheart** (new Heroic, on the Floralist + Darkblade sheets):
  - Resistant to light and poison.
  - In Crisis, after losing HP: an ask to fill 1 section.
  - Shadow Strike asks Dark or Poison; Poison deals +2 × the filled sections.
- **HUD** (port of mockup r8):
  - Chip on the plate: the seed in its 4-section ring. Clicking it opens a read-only view.
  - The panel docks above the plate, closed by default. Other players see a read-only copy.
  - Plant sprites (pixelfx, 5 stages) in `assets/floralist/`.

## Invoker
- **Strength of the Five Wellsprings** (renamed from "...Wellspring"):
  - After an invocation, you and up to one ally step an Attribute die up.
  - Air INS, fire DEX, bolt MIG, ice WLP; earth / Moon / Sun pick any Attribute.
  - Plays `iv_five`.
- **Bend Magic** (new Heroic, on the Invoker / Elementalist / Entropist / Symbolist sheets):
  - Triggers when an enemy's offensive spell hits or misses you and its Magic Check result is even.
  - Gives a free Invocation against that enemy: no MP, no hex, no Linked Invocation.
  - Plays `iv_bend`.
- **Invocation:** scoped tags per wellspring (the engine now resolves `tag@row` against the path taken). Hexes hide while Bending.

## Merchant (agent branch feat/nfa-merchant, merged)
- Trade Points.
- Private Stock.
- I've Heard of It! (examine checks).
- Expiration Date (poison on expired potions and dishes).
- Settlement perks and prices.
- Real Treasure, which resets at session start.
- Power Nap (shared Heroic on the Merchant / Guardian / Wayfarer sheets), with the Napping status: DEF and M.DEF become 5 and it has 3 wake paths.
- Anims: me_stock, me_expire, me_nap, me_nap_wake.

## Animations
- 26 takes (`scripts/nfa/nfa-anim.js`, `FUCompanion.api.nfaAnim.play`).
- They were generated from the approved anim mockups.
- The missing pixelfx poison clips were uploaded to Forge. Nothing was overwritten.

## Defaults taken overnight (to confirm)
- Wrathful Carnation reuses the existing Provoked status, which already forces "include you".
- A status seed's T1 pick dims foes that already have the status.
- Strength's clear removes every Wellspring Strength buff from allies, including a second Invoker's.
- Tree of Life also asks at battle end. Greater Chloromancy and Carnation do not.
- Shadow Strike changes go only to the world item, the Darkblade sheet and PCs. Monster copies (Surtur, Geist) are untouched.
- Training Ground guests that are in the battle (King Gorger, Fairy) count as party for the auras.
- The Merchant agent's defaults are listed in its hand-back. Among them:
  - An inn short rest gives no Trade Points.
  - A camp rest asks the GM.
  - Napping cannot be cleansed.

## Tests
- Runner `checks/nfa-floralist.js` (FSM, headless) passes these scenarios:
  - plant → grow → rows → bloom → clear;
  - Graft (Clock kept);
  - Carnation → Provoked;
  - Asphodel Shaken ×2 → damage;
  - Chrysanthemum retype on the party;
  - Dahlia aura self → party.
  - The second migration run makes no changes.
- `checks/nfa-invoker.js`: the air and earth picks work.
- `checks/nfa-merchant.js`: `fails: []` on 2 runs in a row.
- `test/nfa-dry.js`: all 26 takes pass.

## Owed
- Real-table look: the Garden panel, the plate chip, and a player client (remote pick plus the spectator mirror).
- Not exercised in a sim:
  - Hookleaf's first-hit bite (the AI never landed a hit after T2);
  - Bend Magic (needs an enemy offensive spell);
  - Brambleheart's fill and the Shadow Strike Poison pick;
  - Hermit Iris study tiers.
- Paying for Fabula-point skills with Trade Points is only partly covered (Merchant).
