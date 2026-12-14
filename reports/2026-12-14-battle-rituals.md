# Rituals in battle + Fast Ritual

For: sarunphat. New `battle-director/battle-ritual.js`; small hooks in `skill-effects.js` (one effect kind, one menu
source family, a clock-menu tag filter), `skill-formulas.js` (four identifiers, ACTIONABLE_CLOCK_COUNT skips ritual
clocks), `state-handlers.js` (Complete Ritual's check pair + DL), `ritual-cast.js` (exports `outcomeCard`), the sim
(`objective` script directive), and one data migration (`2026-12-14-battle-rituals`).

## What was wrong
The Ritual window only worked outside battle ("conflict flow is deferred" in ritual-const). So Fast Ritual, whose whole
effect is the in-battle Ritual Clock, was text only, and it was the last gap on Chimerist and Elementalist logic.

## What changed for the table
Three new Objective options (core p.121):
- **Begin Ritual** (party members who know a Ritual discipline, one Ritual at a time): pick discipline, potency and
  area before the roll. A Ritual Clock appears (Minor 4, Medium 6, Major 6, Extreme 8) and this INS + WLP check
  fills the first sections (DL 10, normal clock margins). Nothing is paid yet.
- **Channel Ritual** (anyone, while a Ritual Clock is on the field): an INS + WLP check fills it. Clock Interaction no
  longer lists Ritual Clocks, and players can't click the clock panel for free during battle.
- **Complete Ritual** (the caster, once the clock is full): offer a material or none. Rows you can't afford are greyed,
  so if you can't pay you drop back to the menu with nothing spent. The check is the discipline's Magic Check against
  the potency DL. The MP and material are paid now, success or failure, and the usual Ritual card is posted.
  On a failure the GM narrates how it twists.
- **Fast Ritual**: the caster's clock is 2 sections smaller, never below 4 (Medium and Major 4, Extreme 6). The menu
  shows "Clock 6 → 4 (Fast Rituals)".
- A battle that ends before the cast removes the clock (lifecycle "combat") and costs nothing.

## Checked
Snapshot runner, real fight flow (`tools/snapshot-runner/checks/battle-rituals.js`, Keren casting Ritualism):
- Medium: clock 6, Begin 3/6, Channel 6/6, Complete paid 30 MP, 20 vs DL 10, success.
- With Fast Ritual: clock 4.
- Extreme with weak dice: 5 vs DL 16, fails, 50 MP still paid.
- With Mystic Horn: 24 MP, the horn is used up, and the card shows the discount.
- 5 MP at the cast: the material menu is all greyed, the action is cancelled, nothing is spent.
- Migration run twice: three items, the second run changes nothing.
- Gates: Zarg (no discipline) 0, Hina 4 disciplines; the Elementalist sheet (has Fast Ritual) gets Medium 4, Extreme 6.

## Known
- Begin and Channel always roll INS + WLP. That is the Magic Check pair of every discipline except Arcanism (WLP + WLP);
  Complete Ritual uses the right pair for all of them.
- Party members only (scope "pc"). Enemy rituals stay hand-made GM clocks.
- No camp-buff MP question in the sim (`SimMode.active`); at the table Meditate is still asked.
- The new options need a full page reload (battle-ritual.js is a plain static import).
- No own animations yet: the actions play the default.
