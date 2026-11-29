# Abandoned Monastery doors (to-do 32)

World data only (scenes store). No code, no migration.

## What was missing

Nothing on Abandoned Monastery (Valley_Map016 `fWcFHcIHLO8WOrlr`) led to its Interior (Valley_Map017 `YnGINTK5qxtt0rnO`), where Asura's event is, and the Interior had no way out.

## What changed

Two invisible step-in warps with the "Enter X?" confirm, copied from the map's existing exit tile:

| Door | Tile | At (x, y, size) | Lands at |
|---|---|---|---|
| Monastery doorway → Interior | `M16DoorIn2Int01x` | 935, 222, 100×88 | 900, 960: just inside the gate, south of Asura's trigger |
| Interior south gate → Monastery | `M17DoorOut2Mon01` | 790, 1050, 220×80 | 930, 375: on the stairs below the doorway |

Script: `tools/safe-edit/bin/_monastery-doors-2026-11-29.js`. The only document changes are those two tiles and the two maps' tile lists.

## What you need to do

- Pull. Restart only if your server is running this world.
- If one of your save slots holds Valley_Map016 or 017, loading it rebuilds the saved tiles and removes the doors. Tell me and I'll send the slot patch.

## Not checked

Nobody has walked the doors in the running game yet. On a copy, no wall crosses the walking lines to either door.
