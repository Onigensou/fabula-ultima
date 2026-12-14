# High Fantasy Atlas classes: Commander, Dancer, Chanter (v1.0.805, 2026-12-14)

Plan and review page: https://claude.ai/artifact/1dWGE3TV1qxq1CRroXEcSf (rounds r1 to r5; everything approved).

## Logic
- Commander:
  - Bishop's Edict (Tithe / Zeal) and King's Castle (Siege / Supply), with Ceaseless Battlefield halving the cost (new adjust_cost `multiply` op).
  - Charging Cavalry.
  - Queen's Gambit (heal or a free command after the marked attack).
  - Tabula Rasa (in Crisis, each foe loses HP by level).
- Dancer:
  - the nine dances;
  - Paso Doble;
  - Showstopper, with Curtain Call / Spotlight (up to 3 different dances free, then the lock);
  - Maenad renamed.
- Chanter:
  - Magichant verse chain mc_* (compose, Low/Medium/High targets, MP / FP, sing);
  - keys, tones and the Power Chord;
  - Sound Barrier, Vibrato, Resonance (Rally / Echo) and Theme Song (BGM swap);
  - Menacing retype;
  - Energetic clock;
  - Siren's Song ritual;
  - the Stave gauge on the plate;
  - a Songbook page in the Party Menu.
  - Cradle gets Magichant SL 3.

## Chanter HUD (approved r4: the Wheel)
- The Verse composer docks above the player's plate and grows upward. The centre of the screen stays clear and there is no dim.
- Layout: volume fader | key wheel | score line, read-out and Sing. The tone piano runs across the bottom.
- Each pick updates the panel in place, so it no longer rebuilds on every click. The target rings update the same way.
- The other players get the same docked panel, read only, following live ("X is composing…").

## Animations (25 approved takes, module-borne family "hfa")
- How they ship:
  - `tools/move-engine/moves/hfa/moves.js` is the mockup's spec, byte for byte. `game.js` adapts it to the game.
  - The build `tools/move-engine/build/hfa-anims.js` writes `scripts/hfa/hfa-anims.js`.
  - Routing goes through attack-takeover → `scripts/hfa/hfa-anim.js`.
  - The migration `2026-12-14-hfa-anims` wires everything.
- Differences from the mockup, where the game needs them:
  - Showstopper plays in parts: a spark when it opens, a spotlight on each dance, and the curtain at turn end. The Curtain Call icon appears when it opens.
  - Queen's Gambit is split into the marked turn, then a heal glint or a command glint, depending on the pick.
  - Theme Song: the record ring plays, and the music starts 420 ms in.
  - Follow my lead (Dancer) shows the ally only if that ally is among the action's targets.
  - The Charging Cavalry sword (Item Icon/sword.png) is inlined into the bundle.

## Checks (runner, snap-hfacls)
- hfa-classes, all scenarios OK.
- hfa-chanter, 15 scenarios OK.
- Anim migration: applied on boot; a second run changes nothing.
- Composer proof shots at 1920x1080 (docked, picks, spectator): the same node is kept across picks and the rise plays once.
- Move-engine dry run (`tools/move-engine/test/hfa-dry.js`): every take passes.

## Owed
- A real-table look and a player-client check, including multi-client spectators of the composer.
- Live checks of Menacing retype, Rally +SL and Echo MP (the sim can't aim Low or pick Resonance).
- Level Up picks for Commander, Dancer and Chanter.
