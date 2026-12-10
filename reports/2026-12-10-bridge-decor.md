# Suspended Bridge battle decoration (2026-12-10)

Branch `feat/bridge-decor` (worktree `worktrees/bridge-decor`), off main 0f0b9ac2. v1.0.769.
Approved mockup: r2 https://claude.ai/artifact/PEk1jQ58Zs4WGzQ9iQAgq4 (all effects approved; Wet glints dropped in r1 review, cloud mist added).

## What ships
Ambient preset on `DragonsGate_Bridge` (the Dragon's Gate fight backdrop), in `battle-stage-3d-rules.js`:
| Effect | Where |
|---|---|
| Cloud mist (cloudsea) | purple cloud bank drifting behind the rail, fades out before the painting's top edge |
| Lantern flames | 5 lanterns on the rail posts |
| Mist through the rail | haze band along the rail |
| Updraft over the edge | low haze rising from the bridge lip |
| Wind gusts | streaks across the deck |
| Abyss motes | lilac motes over the deck |
| Lantern sparks | sparks from each lantern |
| Distant lightning | soft lilac flash every ~10 s |

Engine change: `createAmbientFx` takes an optional painting `size` (this map is 4000x1333; every other map keeps the 2560x1270 default). Cloud mask, cloud tiles and gust wrap use it.

## Check
- Rules tests: 242 passed (new Suspended Bridge cases: size, no glints, 5 lanterns, every effect inside the painting, other maps unchanged).
- Sandbox fight, port 30007, branch code, 1920x1080, sidebar collapsed: ambient on, 63 sprites, **60 fps** on both side views, no ambient errors. On/off shots match the mockup look (lantern glow, cloud mist behind the rail, haze).

## Coordination
Peer branch `feat/dg-anims` (Dragon's Gate anims) touches `dragons-gate*.js`, a migration and assets; no shared file except module.json version (it will take 1.0.770 after this lands).

## Not changed
No world data, no save slots (code-only preset).
