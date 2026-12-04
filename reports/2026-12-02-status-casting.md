# Party Menu Status: Casting stats (v1.0.722)

Now that Cast X is in the game (v1.0.718), the Party Menu Status page shows each hero's Cast Speed and Focus.

Approved mockup (round 1): https://claude.ai/artifact/LsSpWm1K6xhTSCjEb9wt8q

## What players get

- **Battle tab:** a new **Casting** section after Critical.
  - **Cast Speed** as a % (green above 100, red below). The hover card lists the DEX + INS dice part, each effect, and the Total. It notes the 50–200% limit when that limit applies.
  - **Focus** as a flat bonus, with its sources on hover.
- **Left column:** **CAST 120%** joins the DEF / M.DEF / INIT line (Status page only; the Equip page is unchanged).
- The break check dice (MIG + WLP + Focus) stay hidden, per the earlier ruling that the check is backend only.

## How it works

- `party-menu-stats.js`:
  - `castingRows` + `castSpeedParts` read the engine's own `castSpeedOf` / `castFocusOf` (`battle-director/cast-x.js`) and its constants (`cast-x-rules.js`), so the page and the battle bar never disagree.
  - `tipHTML` takes an optional `tipTotal` for rows whose total isn't a plain sum.
- `party-menu-view-gear.js`: `defenseLine(actor, { cast: true })` on the Status page only.
- `party-menu-app.js`: the defense line wraps, with `is-up` / `is-bad` colours.

## Tested (snapshot runner, snap-caster, canvas off)

- Check: `tools/snapshot-runner/checks/status-casting.js`.
- Hina 110%, Keren 120%, Blanche 110%, Zarg 120%, Focus — for all, each equal to the engine.
- A test effect (+20% Cast Speed, +2 Focus) on Zarg: 140% and +2, with both hover cards listing it.
- The Equip page has no CAST.
- 26/27 passed. The one failure was the runner's Forge-upload noise, filtered afterwards.

**Not tested:** a real server, player clients.

**Found, not fixed (pre-existing):** any Party Menu re-render (for example, the first open's late data) wipes a Battle-tab hover card until the mouse moves again. This affects every row.
