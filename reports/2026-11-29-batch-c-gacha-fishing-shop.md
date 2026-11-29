---
id: 2026-11-29-batch-c-gacha-fishing-shop
title: Heads-up — gacha on the Spectator + theme, fishing is opt-in to watch, Hako restock rules (touches itemTransferCore + camp-socket)
status: open
severity: minor
reporter: onigensou
assignee: sarunphat
component: gacha-system, camp-system (fishing, camp-socket, minigame-sync), map-system/fishing-spot, shop-system/shop-roster, item-transfer/itemTransferCore
introduced_in:
fixed_in: 1.0.703
---

Fixes for to-dos 6, 9, 11, 14 and 25 of `2026-11-28-session-report.md`, plus one shop bug
found on the way. Read-only for you unless something looks wrong. Close it
(`status: verified`) once you've had a look.

**After pulling:** restart the server (new script in module.json) and boot once as GM
(migration `2026-11-29-hako-skeletal-key`).

## What changed

### Gacha (6, 11, 14)
- `gacha-watch.js` `endLiveReveal` + `gacha-fx.js` `closeSoon`: the always-spectator account
  closes its reveal when the roller does, or drops out. Mid-reveal it jumps to the summary
  and closes 4 s later. `REVEAL_END` now carries `failed` / `unplayed`; a failed wish ends
  at once for watchers (it used to wait out the 20 s result timeout).
- `gacha-audio.js`: every hold plays the theme, so watchers hear it. The volume is the raw
  core setting (it was run through `inputToVolume` twice). One timer-driven fade. The slider
  is followed through `globalPlaylistVolumeChanged` / `globalAmbientVolumeChanged`;
  `updateSetting` never fires for client settings.
- Mirror (`gacha-bootstrap.js` `syncMirror`, `gacha-ui.js` `mirrorTo`): the stream account
  shows a read-only copy of the first browsing player's machine (banner, Details, Exchange,
  History). Never a GM. Presence gained the ops `panel` and `ask`.

### Fishing (9)
- New `activities/activity-fishing-watch.js` (`CAMP.FishingWatch`) decides who sees a
  session; its header has the table. `FISHING_START` goes through it, on the sending GM too.
- `CAMP.MG.requestSync(gameKey)` takes an optional game, so a watcher joins only that one.
- `fishing-spot.js`: the bait refund asks `FishingWatch.isRunning`, not whether the panel is
  on the GM's screen.

### Hako (25)
- `shopRoster.stocked` on the shop actor: extra goods that come in at a Rest with their own
  chance when not on sale. The migration seeds the Skeletal Key (50%, 1 in stock, 1,500 z).
- `itemTransferCore.js` `keepsEmptyListing`: a shop listing with a `baseQty` flag stays at 0
  ("Sold Out") instead of being deleted. Before, buying the last one removed the listing and
  the Rest refill never brought it back.

## Checked
Four real clients (GM, two players, Spectator) on a sandbox copy with the canvas off; the
shop on GM + one player. All 7 of Hako's consumables: bought out, refused, refilled at Rest.

Not checked: the theme by ear, joining a fishing session mid-cast or mid-fight, a session
started from a real fishing spot, the bait refund path.
