# Necromancer class completion (v1.0.809, 2026-12-15)

Plan and review page: https://claude.ai/artifact/FPmdMCfy2oSGA2Yoo1pFSX (rounds r1 to r3, everything approved).
The user approved the logic build ("approved on Children of the Grave") and the push ("push").

## Logic (migration 2026-12-15-necromancer)
- **For Whom the Bell Tolls:** one prompt on a single-target spell, gated on Grave Points; the toll and Shaken branches each play their own take.
- **Drain Spirit / Drain Vigor:** both drain and heal the caster. Drain Vigor had no self-heal on any copy before.
  - Heal = half the drain, rounded down (`floor`). The old formula could leave half points.
  - **Harvester of Sorrow:** the heal becomes the full drain.
- **Pulse of the Maggots:** locks the target's affinity to its book value (new `aeAffinityLock` gate in syntaxExtender-conditionalChangeGate).
- **Rondo of Nightmare:** the spell's element is locked to dark, shown as a "Rondo: locked to dark" chip on the plate.
- **Fear Is the Key:** Grave Points capped at SL of Beyond the Realms of Death + 1.
- **Birth of the Cruel:** the Minion goes into the summon folder (was "Blue's PC").
- **Children of the Grave:**
  - An effect "Speaks with the Dead" grants the Undead language (flag `grantsLanguages`).
  - The new Party Menu Languages block lists every language a party member has.
  - Companion skill **Children of the Grave: Speak with the Dead** (fixed id NecroSpeakDead01): pick an undead, a question box opens, the GM answers in the undead's voice.
  - Once per scene. A battle counts as its own scene: the marker clears at battle start and end.
  - Outside battle: a button on the Party Menu Languages block for players, and a button on an undead token's HUD for the GM.

## Animations (migration 2026-12-15-necromancer-anims, family tools/move-engine/moves/necro)
Six takes ported from the approved mockup: nc_raise, nc_save, nc_gain, nc_rondo, nc_bell, nc_pulse.
Differences from the mockup:
- nc_save uses the actor's KO sprite when one is wired; otherwise it plays the mockup's lean-and-fade.
- The Rondo wave plays after the whole spell has resolved.
- The raised Minion keeps the Zombie status tint while it lasts.
- The Grave Point wisp plays even at the cap.
- Fear Is the Key's wisp starts from the Shaken / Weak creature.
- The Pulse cue may play its "off" beat at battle end.

## Checks
- Snapshot runner check `tools/snapshot-runner/checks/necromancer.js` (profile runner.necro.json): no failures.
  Drain Spirit took 49 MP and gave all 49 back with Harvester, and took 39 and gave back 19 without it.
- Animation dry run `tools/move-engine/test/necro-dry.js`: 20 passed. check-esm OK.
- Both migrations rerun: no changes, animation steps kept.
- Real-server first GM boot: "2 ran, 0 failed, 302 total", ledger holds both keys, version 1.0.809.
- Whole-world export: 1 added (Speak with the Dead), 19 modified, 0 removed.

## Save slots
Script and backups: save-backups/2026-12-15-necromancer/.
- Slots 1 and 3: Keren's Beyond the Realms of Death, Fear Is the Key, Children of the Grave, Birth of the Cruel, For Whom the Bell Tolls rebuilt from the world; Speak with the Dead added; Hina's Drain Spirit rebuilt. Slot 1 party actors now identical to the world.
- Slot 2: holds no Necromancer data, untouched.

## Owed
- Speak with the Dead has no animation (none was proposed). The class tracker shows Necromancer as "Anims owed" for it.
- Side-by-side proof shots (mockup vs game, 1920x1080, sidebar collapsed) on a separate sandbox port.
- Real-table look: the Languages block, the question box on a player client, the GM token-HUD button, the Rondo chip, the Rondo wave timing, the KO-sprite death save, Fear's cap in battle.

## Round 4: Speak with the Dead animation (v1.0.811)
- Approved mockup take nc_speak (plan page r4). Migration 2026-12-15-necromancer-speak-anim sets flags.animSolo { family: "necro", move: "nc_speak", turn: "nc_speak" } on every copy of "Children of the Grave: Speak with the Dead", so it plays as the action's own animation and the question box opens on the ◆ gate.
- Difference from the mockup: the spirit sinks back when the take's listen hold ends, not when the GM answers (the box is a chat prompt with no fixed answer time).
- Checks: dry run nc_speak (gate 520 ms), router test 21/21, runner check speak / speak-battle / speak-anim no failures, real GM boot "1 ran, 0 failed", world export 3 modified 0 removed.
- Slots 1 and 3: Keren's Speak with the Dead copy rebuilt (backups save-backups/2026-12-15-necro-speak/); slot 2 untouched.
- Class tracker: Necromancer Complete.
