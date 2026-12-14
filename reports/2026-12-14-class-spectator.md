# Class battle spectator gaps (v1.0.804, 2026-12-14)

Rule (user 12-14): in a battle, players who are not acting must see what the acting player is doing, including classes with their own HUD.

Already covered (no change): Ally Watch (battle-director/ally-watch.js) mirrors the acting player's drawer menus (lists, targets, cursor, skill card) during their turn; it stands down on purpose while an action card is up.

Fixed:
1. Auto-fired passives (on/force) route their in-chain pickers to the reactor's player (standalone-reactions.js). Reaper Tempered Soul at conflict start no longer opens on the GM's screen. The GM still races a copy.
2. `confirm` rows go to the acting player when the chain has a remotePrompt (skill-effects.js confirmButtonDialog), e.g. Rogue's See you later.
3. Die swap (Psychokinesis): other players' plates say "Waiting on X · <check>: die swap".
4. Gourmet Kitchen: the cook's copy sends open/state/close (gourmet-kitchen-watch.js); the other players see a read-only Kitchen that follows live, including the d12 of a new pair, and "Cooking X!" on close.

Checks (runner, one GM client): class-spectator 24/24 on snap-gourmet; gourmet-w1-battle 7/7; reaper-w1 28/28.

Owed: real multi-client look (player owner, second player, Spectator client, GM acting for an offline player); a watcher who reloads mid-cook sees the Kitchen only from the next one.
