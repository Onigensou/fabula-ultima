# Gun / Whip / Spear gacha sets — build report (12-07)

Branch `feat/gacha-gws` (worktree `worktrees/gacha-gws`), off origin/main 19ad64ec (v1.0.760). Spec: `reports/2026-12-07-gacha-gws-spec.md`.

## What ships

| Set | Pieces | 2pc | 3pc | Banner (filler) |
|---|---|---|---|---|
| Gearwright | Arquebus Mk. II (+ Heat Blast 135%), Gunsmith's Coat, Calibration Goggles | Primed | Overdrive | "The Barrel Never Cools" (Arm of the Law → Rare) |
| Valkyrie's Descent | Valkyrie Pike (+ Jump / Jump Landing), Valkyrie Plate, Valkyrie Circlet | Lance Mastery | Valkyrie's Choice | "Feathers and Falling Stars" (Last Hope → Rare, text not authored) |
| Velvet Tyrant | Discipline, Velvet Corset, Velvet Choker | Shared Pain | Queen's Command | "Pain Is the Lesson" (Midnight Mistress → Rare) |

New statuses/keywords: Overheated, Heat (journals, registry DATA + DESC hover, link icons, party Status page labels).

## Engine changes (all general, flag- or row-driven)
- `reveal_affinities` effect kind (Goggles): records all 9 elements on the enemy's encyclopedia page.
- `roundEndsLeft` on round_end AEs: "until the end of the NEXT round" (Overheated).
- `check_mod_weapon_<category>` accuracy key (Reloaded, Circlet); party Status page labels it "<Category> Accuracy".
- `pierce_miss_pct` actor flag (Circlet: Pierce miss deals 75%), `weapon_keywords_<category>` (Lance Mastery: spears gain Pierce).
- Weapon flags `attacksAllies` (attack picker lists allies) and `autoHitAllies` (hits on allies land; a GM verdict still wins). Discipline has both; Dominatrix Whip gets `attacksAllies` only, so Midnight Mistress's "hit an ally with a Flail" lines can happen at all.
- Carrier attacks: `carrierCategory` (a set skill swings an equipped weapon of that category) and an `autoHitAllies` rider (Queen's Command).
- Formula `USED_WEAPON_FLAG_<KEY>`: a number off the weapon actually swung (Shared Pain nets Discipline's 50% heal-back without naming Discipline).

## Also fixed (found during the build)
**Weapon hits never carried their damage.** The per-target `creature_deals_damage` fired by an Attack had no damage figure, so `DAMAGE_DEALT`, `HP_DEALT` and `HP_LOST` read 0 on every weapon hit. It now carries what the target actually took. This affects:
- New: Velvet heal-back, Shared Pain, Valkyrie's Choice.
- Existing:
  - Midnight Mending and Mistress Mask (their heals were 0 on weapon hits).
  - **Tempered Banestrix's Carrion Feast**: "heal half the HP dealt" healed 0 until now and will start healing. This is a live monster behaviour change.
- Skills and spells use another payload and are unchanged (Mind Sap, Draining Kiss, Diving Blaze Kick).


`2026-12-07-armor-defense-effects`: four items never applied their printed DEF / M.DEF, because the effects that turn the props into defense were missing:
- Gevurah Robe and Glimmerwing Robe: my own earlier clones, which dropped the donor's Armor DEF/MDEF effects.
- Verdant Force: older; it had no effects at all.
- Shield of Rejuvenation: missing the DEF UP / MDEF UP effects.

The migration fixes the world items and the owned copies (Blacksmith Shade shop, Carlbero). No party member owns any of the four.

## Tests (snapshot runner, headless)
- Gearwright 21/21: data, Heat cap/pay, Overheated round-end timing, reveal, sim (Primed start Heat, Heat Blast → Overheated, Overdrive card fired on the Overheated shot: 15 vs 8–12 on an RS dummy).
- Valkyrie's Descent 14/14 + Last Hope Rare: data, Circlet 75% flag, Jump → Flying + Jumping → landing → Landed, Jump Landing free carrier attack in a sim.
- Armor fix 8/8 (world items + owned copies).
- Velvet Tyrant 21/21. Data, banner and Midnight Mistress → Rare, plus three sims:
  - Whip an ally: hit lands; heal-back is floor(50%); Energized + Clarity; +5 MP; Shared Pain carries 4 charges (7 − 3) and is spent on the ally's next hit; the ally's free Attack fires.
  - Ally in Crisis: takes 0 damage and still gets the riders.
  - Queen's Command: auto-hit, 50% heal, free Attack, Command Spent marker.
- Unit: carrier-attack 36/36, battle-director/shared suites 118 pass. 3 fail on files this branch never touches (client-options `Hooks`, anim-studio file absent in the worktree, `moveRunsFor`).

## Not exercised in a live fight (rows verified as data only)
- Gunsmith's Coat Reload (needs an Item action in a fight).
- Calibration Goggles VU +5 (test dummy is RS).
