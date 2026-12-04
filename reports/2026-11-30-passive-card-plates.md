# Passive cards waited 1.5 s behind the docked round bar (to-do 12)

For: sarunphat. `director-round-banner.js` is shared and one function changed there (`activateLayer`).

## What happened at the table (session 2026-11-28)
The host: "the first fight is pretty fast, in later fights the cards spawn in a staggered order."
A read-only recorder ran on the GM and the Spectator for the rest of the night (132 cards each):
- Spectator: 121 cards showed a median 1.56 s after they arrived (1.51 to 1.76 s). The other 11 all came
  before Round 1's bar or outside battle and showed in about 10 ms.
- GM: 95 cards late by the same amount, 37 on time. The on-time ones are the openings plus two stretches
  inside the Rakshasa fight that start mid-round and end at the next Round plate.

## Cause
A new card waits (up to `PLATE_WAIT`, 1500 ms) while a plate is registered in director-surfaces, and a
passive cannot join a live card meanwhile. `PLATES` in `director-passive-card-ui.js` listed
`"round-banner"`. That kind is not a plate: it is the docked round bar. `activateLayer` registers it at
dock and it stays until the next round's exit or the battle-end hide. So from Round 1's bar to the end of
every battle each card waited the full 1.5 s, and a second passive replaced its character's card instead
of joining it. In since passive card v2 (v1.0.521). The round plate itself was never the problem: it
registers its own timed `round-plate` animation.

Why the GM looked different: a rewind calls `stop({ cleanupTokens: false })`, which runs
`clearAllSurfaces()` (director-boot.js), then `showRoundBannerForResume(…, { animate: false })` →
`activateLayer`. That skipped the registration because `_bannerSurfaceId` was still set. The GM's
registry then had no round bar until the next ROUND_START, so the GM's own cards ran on time while every
player's stayed late. Players never get the wipe.

## Change (v1.0.709, branch fix/passive-card-plates)
- `passive-card-ui/passive-card-config.js`: the plate list lives here as `plates`
  (`round-plate`, `turn-banner`, `battle-loader`), without the round bar.
  `timing.JOIN` 1000 → 1600 (approved by the host): at the table the host fires the passives of one beat
  0.4 to 1.6 s apart, so a hit's second rider kept replacing the first one's card.
- `passive-card-ui/director-passive-card-ui.js`: `PLATES = CFG.plates`.
- `director-round-banner.js`: `activateLayer` registers again when `hasSurface("round-banner")` is false.
  Nothing treats that kind as a plate any more; this only keeps the registry true after a rewind.
- `passive-card-plates.test.mjs` (new, bare Node): reads how each kind is registered in the source and
  holds `plates` to timed animations plus the battle loader. It fails if the round bar is put back.

No world data, no migration, no new `module.json` entry. A page reload picks it up.

## Verified
- Offline: the 11-28 arrivals replayed through a port of the pacing code. With "the bar counts as a
  plate" the replay reproduces all 132 Spectator cards (median error 22 ms) and 131 of 132 GM cards once
  the two rewinds are modelled. Without it: 125 of 134 cards show on arrival, total waiting 200 s → 4 s.
- Sandbox copy of the world, the Electron GM plus a real player client (Spectator account), a full battle
  on Valley_Battlemap001 (Hina, Keren, Blanche vs Training Dummy), the same script on both builds.
  Times are from the event reaching the client to the name being on screen, on the player client; the GM
  matched within a few ms unless noted.

  | Case, with the round bar docked | v1.0.708 | fix |
  |---|---|---|
  | 8 new cards fired on arrival | 1508 to 1522 ms | 1 to 3 ms |
  | Real passive at Hina's turn start | 1532 ms | 202 ms (waits for the turn banner to pass) |
  | Real opening passives after a rewind to Battle Start | 1065 to 1578 ms | 0 to 3 ms |
  | 3 cards after a mid-round rewind | GM 1 to 183 ms, player 1511 to 1690 ms | both 1 to 3 ms |
  | GM registry after that rewind | no `round-banner` | `round-banner` |
  | Card fired 0.9 s into a Round plate | 1512 ms | 1306 ms, until the plate left (still held) |
  | Card fired 0.3 s into a turn banner | 1512 ms | 1309 ms, until the banner left (still held) |
  | Same character again after 1.3 s | joined only because both waited | joins as a line at once |
  | Same character again after 1.8 s | new card, 1693 ms | new card after the swap, 182 ms |

  A real attack (Keren, +7 Psychic Dagger on the dummy) on the fix: Spellweave showed in the same 10 ms
  on both clients.
- BD unit suite: 84 pass. `crisis-keywords` and `impact-offsets` fail on main too.
- Not yet seen: a real session. The recorder runs from the start of the next one.

## Seen, not changed
The cards now show when the GM sends them, so what is left of the "stagger" is the GM firing the passives
of one burst one after another. Gap between two passives of a burst: about 150 ms in the sandbox (fresh
GM, one player), 0.4 to 1.6 s at the 11-28 table. That is host speed (to-do 13 of the session report),
not the card UI.
