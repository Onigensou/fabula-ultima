# Weekly Batch B: combat and gear (2, 3, 7, 10, 16, 17)

Code plus one migration. Restart the server, load a GM client once, then F5 every client. v1.0.704 also carries the Hako trinkets migration (Batch C). World commit owed after that boot.

## What changed

- **2 Bimagus.** A `free_of_cost` cast no longer runs the caster's MP through `affordableTargetCount`, and the GM-side cost gate (state-handlers, skill TARGET) no longer refuses it or offers Vismagus. That gate was the real cause of "no card" at 5 MP. The grant's own budget (`mpCapTargetCount`) still applies. Acceleration is unchanged: its text says the MP is paid.
- **3 Icarus Wing.** `resolveAeTemplate`: when an effect link is dead, the skill's own effect with the same id is used. Items copied stash → PC keep their effect ids, so this covers any of them.
- **3b Flight gear outside battle** (`flight-gear.js`). Gear that grants Flying through equip rows (Bamboo Copter; Icarus Wing moved to the rule below) now arms on equip and drops on unequip outside battle, and is re-armed after a fight. Other gear's equip rows stay battle-only, so curses (Muramasa, Ball Gag, Blindfold, Cursed Ivory Statue) do not arm on the map.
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

## Icarus Wing (host's call, 11-29)

Migration `2026-11-29-icarus-wing-flight` runs on the GM's boot and changes the world item plus every actor's copy. The Flying now follows a derived-status rule (worn, not in Crisis, not Icarus Grounded), like King Gorger and the Spirit Hawk: no turn counter, Grounded while in Crisis, gone for the rest of the scene after Fire damage, and it works outside battle. The old grant / drop rows are retired and the text says so. Checked in a 5-round simulated battle. `derived-status-reactor` also re-reads an actor when an item leaves it.

If one of your save slots holds an Icarus Wing (Hina, Zarg), tell me and I'll send the slot patch.

Bamboo Copter still has the 3-turn counter and no Crisis rule. Not changed.
