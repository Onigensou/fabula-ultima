# Dragon's Gate — first playable build (2026-12-09, overnight)

Branch `feat/dragons-gate` (worktree `worktrees/dragons-gate`), off main 534206df. **Committed locally, NOT pushed.**
Spec: `reports/2026-12-09-dragons-gate-spec.md`. Numbers rough, art placeholder (as agreed).

## Done
| Commit | What |
|---|---|
| c29f77ae | Battle sides: `battle_side` AE (left / right / both). Creatures only target their own side and the Gate; mirrored in the action reader, skill formulas, reaction evaluator, token picker; Provoke can't drag across. Drift test +8 cases. |
| 4340a6f0 | Back Plating: `back_plating` 0.5 on the Gate halves hits from attackers on its back side (Crush pierces). |
| ab376186 | Conflict event `dragons-gate`: random 2/2 split, Behind heroes stand left of the Gate facing it, Cross the Hall action, About-Face (round 4, then every 3), Gate move markers per turn, Overdrive gauge (Gate Crash, x30, locked, repeats), rules panel, cleanup at conflict end. Formula words IN_FRONT_OF_SOURCE / BEHIND_SOURCE. |
| fcfdbd19 | Migration `2026-12-09-dragons-gate`: the boss (6 moves + Back Plating), Cross the Hall Objective, bridge battle scene (conflict event set), Suspended Bridge exploration scene with the encounter event, Map005 Story tile + Camp tile. |

Art (placeholder, ChatGPT, on Forge, new files, nothing overwritten):
- `Campaign/The Legend of Dragonslayer/Image/Map/Game Map/Fafnir_Castle_Bridge.webp` (exploration, 1024x1536)
- `Campaign/The Legend of Dragonslayer/Image/Battlemap/FafnirCastle_Battlemap003.webp` (battle, 2560x1270)
- Originals + 2nd takes: `E:\Art(New Com)\DND\Fabula Ultima\Resource\Animation\Map Generation Experiment\Dragon's Gate Bridge\`

Encounter flow (event tile ~70% up the bridge, step-in): ! emote → dim + "Something's Coming..!" → camera to the doors → rumble + shake → gold flash + crash → the Gate fades in rising → roar → boss battle (normal engagement). Victory: the Gate token fades out, switch `DragonsGateDown` ON (event never fires again). A Leave button at the arrival goes back to Map005.

## Sandbox test (port 30001, world copy, branch code)
Migration ran clean on a copy of today's world: actor + 7 items + Back Plating AE in the Fafnir Castle folder, both scenes, Map005 story/camp textures, Objective. Then a 5-round battle, the Gate on autopilot, player turns skipped:
- Split 2/2 random (Keren + Zarg Front, Hina + Blanche Behind); Behind pair stood left of the Gate facing it. Gauge started (x30, locked).
- Gate AI followed the markers: face = Kiln Breath on the Front (2+ there), tail = Rubble Spit / Hinge Lash on Hina (Behind).
- Round 3: Overdrive full → Gate Crash as a free action on the Front only, gauge restarted.
- Round 4: About-Face: front flipped to left, sprite flipped, chips swapped (Hina/Blanche now Front), Kiln Breath then hit them.
- Cross the Hall action: Keren ran to the left side, chip Front, faces the Gate. Objective menu lists Cross the Hall.
- Exploration scene checked by eye: walls follow the rails, Gate token hidden by the doors, trigger strip mid-bridge, Leave pad at the steps.
Not driven: the bridge cutscene itself end-to-end (needs a party token walking in), Back Plating damage numbers in the live fight (unit-tested in 4340a6f0), F5/rewind mid-fight.
Known: an Ambush Free Round skips the event's turn beats (house rule), so the Gate then only uses Gate Fang; the bridge battle uses normal engagement.

## Needs your decision
- **Where does the bridge lead after the Gate?** Right now the doors at the top go nowhere; only Leave (back to Map005) exists.
- Battle BGM: blank = the default battle track. Pick a boss track if you want one.
- 3D stage: the new battlemap has no depth map / preset yet, so the arena is flat. Owed with the real art.

## Owed
- Real-world first boot (the migration runs on the real server, then world-export + slot patching per the save-slot rule).
- Real-table look; side chips in the HUDs (new-status rule: keyword chips, journal, party Status page); paper sims don't know sides.
- Push (push gate: plan + your go first). Worktree removal after merge.
- Real art: Gate sprite, battlemap depth map, exploration walls tuned to the final art.

## 12-10: real sprite

- **Art:** the user's parts (`Sprite/Monster/Dragons Gate`) assembled on the review page (https://claude.ai/artifact/TWf7owLbkSFyn7JhUUKiZZ, rounds r1-r6) and saved to `_assembled/`. Idle v1 from the rig pipeline (16 frames x 150 ms), shipped as `assets/dragons-gate/Gate_Face_Idle.webm`, `Gate_Back_Idle.webm`, plus stills `Gate_Face.webp`, `Gate_Back.webp`.
- **Stage (`dragons-gate-stage.js`):** each look is a looping video (the hidden one is paused; stills under reduced motion), stands on its own floor point and is projected through the 3D camera every frame, mirrored while the Front is on the left. Placeholder colour grade off. Per-look spot and size in `TUNE.looks` (user-tuned).
- **Crossing arrows:** faint floor chevrons past the wall end, pointing at the other side; drawn only for a player whose own hero can Cross the Hall right now (on a side, HP > 0, not Grappled). Not for GM or spectators.
- **Formation:** `FORMATION` offsets per side (left x -286 y -2, right x 116 y 175); members keep the game's placement inside it.
- **Action card:** a nudge away from the dragon's head was tried and reverted on the user's call; the card stays centred.
- **Migration:** token art = face still (size kept at 1.841 so the Iron Grasp hold slots still work); bridge token = face still.
- **Verified:** game vs page matched in the same 1920x1080 sidebar-collapsed framing (back within 2 px, face within ~7 px; camera sway ~20 px); 60 fps with both videos; turn squeeze; arrows per side. Fresh real-server first boot on a copy of the current world (12-10): `2026-12-09-dragons-gate` ran, 0 failed; actor, Cross the Hall, both scenes and Map005 tiles created.
- **Tests:** all module tests pass except 6 that fail on main too (anim-run-scope, crisis-keywords, impact-offsets, soul-fx-look, return-look, return-stage).
- **Also on this branch:** removes the v1.0.754 `.dhud-pcard { position: relative; }` rule that broke the HUD panel layout.
- **Not done:** the six Gate moves still use stand-in lunge animations (Kiln Breath has no fire effect); actor portrait (`img`) is still the Forge placeholder; Iron Grasp grab/release placement re-check with the new art.
