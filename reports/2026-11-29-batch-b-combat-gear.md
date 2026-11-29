# Weekly Batch B: combat and gear (2, 3, 7, 10, 16, 17)

Code only. No world data, no migration. Restart the server or F5 every client to load it.

## What changed

- **2 Bimagus.** A `free_of_cost` cast no longer runs the caster's MP through `affordableTargetCount`, and the GM-side cost gate (state-handlers, skill TARGET) no longer refuses it or offers Vismagus. That gate was the real cause of "no card" at 5 MP. The grant's own budget (`mpCapTargetCount`) still applies. Acceleration is unchanged: its text says the MP is paid.
- **3 Icarus Wing.** `resolveAeTemplate`: when an effect link is dead, the skill's own effect with the same id is used. Items copied stash → PC keep their effect ids, so this covers any of them.
- **3b Flight gear outside battle** (`flight-gear.js`). Gear that grants Flying (Icarus Wing, Bamboo Copter) now arms on equip and drops on unequip outside battle, and is re-armed after a fight. Other gear's equip rows stay battle-only, so curses (Muramasa, Ball Gag, Blindfold, Cursed Ivory Statue) do not arm on the map.
- **7 HP/MP clamp** (`shared/max-pool-clamp.js`). Party characters only, on the primary GM, 800 ms after the last change. It stands down during a save load and a battle rewind.
- **10 Gevurah Robe.** No change: it was already automated (+3 / +6 / +9 for 1 / 2 / 3 targets, nothing when unequipped).
- **16 Invoke Bond.** The card's recompute snapshot now carries `invokeCheckBonus`.
- **17 Barrage.** Added rows are sent to every client (`action-card-rows-append`; an unstudied row ships masked) and the card recomputes, so the new row shows the other accepted reactions.

## Two result bugs fixed with 17

- Barrage, then Invoke Bond: the Invoke worked from the pre-Barrage action and dropped the added target (3 targets became 2).
- Invoke Bond, then Barrage: the added target was shown as a MISS without the Bond (22 against DEF 21).

## Checked

- Old code and new code side by side in the Snapshot Runner for 2, 16, 17 and both Barrage/Bond orders. The player card was the real mirror handler fed by the host's broadcasts, not a second browser.
- Skill fingerprints: 711 of 711 identical to v1.0.702 (compute).
- Unit tests: the same 5 files fail on main (crisis-keywords, impact-offsets, soul-fx-look, return-look, return-stage).

## Not changed, for a decision

- Icarus Wing's Flying carries the default 3-turn counter, while its text says it lasts until Fire damage.
