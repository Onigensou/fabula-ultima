# Skeletal Key picker: no timer, one picker (to-do 24)

## Cause (session 2026-11-28)
The picker's 90 s timeout took an item at random while the party was still talking. Chat:
"Moonsilver Shield ... Skeletal Key used, picked at random (0 left)"; key spent 00:33:43, item 00:35:38.

## Change
- `treasureRoulette-flow.js`: the picker has no timeout. `entry.authority` = the one user who may pick:
  Movement Control's stored main controller, polled every 1.5 s so a hand-off moves the pick.
  A GM picks only after Take over (can give it back). New messages `ONI_TRF_AUTH / CONSIDER / TAKE / FAIL / SYNC`
  (SYNC: a client that loads mid-pick gets the picker back).
- Every screen: an answer is checked against the user whose screen was opened interactive. Before, the host
  re-resolved from a cached snapshot and could drop a valid answer.
- `treasureRoulette-pickerUI.js`: full item card in the confirm, Enter and Escape go back, buttons inert
  for 500 ms, watchers see the item under consideration. Picks go through `onChoice`, not the promise.
- `treasureRoulette-uiKit.js`: `confirm({ armMs, auto })`.
- `tile-event-treasure.js`: 30 s keepalive while the GM runs the flow; the player's 5 min wait restarts on each.

A random pick remains only if the flow dies after the key is spent, or nobody's picker can open.
Not covered (as before): the host GM reloading mid-pick loses the key.

## Verified
4 real clients (GM, GM II, controller, watcher) on a lab copy: 47/47, including 5 min 25 s open, hand-off,
take over, F5 of each non-host role, controller leaving, a normal spin. Forged pick with a real item id
from a watcher: refused; same pick from the controller: accepted. Owed: real-table look.
