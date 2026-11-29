# Session 2026-11-28: world state + findings for the week

World data plus this report. No code and no version bump. This is the world after Saturday's session (the party fought Rakshasa at the Feeding Pit, camped at Valley_Map004 and saved), plus the GM edits made live during and after the session.

## What you need to do

- Pull. No code changed, so no server restart is needed. Restart only if your server is running this world, so it loads the new LevelDB.
- If one of your save slots holds the Valley Gusty maps (Valley_Map014, 018, 021) or Pit Road (Valley_Map019), loading it can bring back the old tile setup there (slots rebuild tiles on Load). Tell me and I'll send the tile patch.

## World changes made during the session

Maps (scenes store):
- **All 4 Gusty tiles** (Valley_Map014 `jdhxOna6HEz7Cfdt`, Valley_Map018 `p3o9xmNTrHmuitlZ`, Valley_Map021 `tj6AAzqhhJBEbL1g` + `Jwkfe2EXHOln5z7B`): `dungeonPathing.forceMoveDirection` cleared (was `PUSH_BACK`). With it set, dp-bootstrap turns the tile into FORCE_MOVE and the Gusty handler, and with it the "Resist the Wind" check, never runs. See bug 1.
- **Pit Road story tile** (Valley_Map019 `uIfufi9iQR9uBhOR`, the Feeding Pit entrance): un-expired (back to Story_Tile.png). See bug 8.

Actors and items:
- **Zarg:** respecced in play from Upgrade + Wildlife Expert to Symbolist. After the session: Magic Symbols removed, Symbolism SL 1 → 2, symbols now Metamorphosis, Truth, Forbiddance, Rebirth (Weakness removed). Flying AE added by hand (Icarus Wing, bug 3).
- **Keren:** +5 Gevurah Robe orbment slot 2 Vitality Up +3 → Accuracy Up (an Upgrade, 2000 z paid). Fabula Point refunded after the Alter the Story demo.
- **Blanche:** Inner Wellspring Lightning → Earth (set GM-side, bug 5).
- **Party stash:** Moonsilver Shield removed; Geo Suits and Terrarium: Camp added. Forget me Nuts handed out (Spell Fencer rework: 5 each, Hina 5 more).
- **Mana Ray (Reanimated)** (`7JMVyQcRdSbAx6Sf`, Keren's persistent summon): gone after the fight. Intended; it's the one doc removal in the report.
- The Altered Fates journal page from the Alter the Story demo was deleted (demo only).
- Everything else is session play: respecs (Hina, Zarg), loot, Hako restock, consumed items.

## Checked

- Every store's WAL replayed and compacted (all `.log` = 0) before the commit.
- world-export report: the one removed doc is the Mana Ray summon (host confirmed). Embedded removals are respecs, gear swaps and Hako's restock. The commit used `--no-verify` because the hook blocks on that removal (host OK).
- Every staged store's CURRENT → MANIFEST is in the commit.
- My save slot 1 was rebuilt from a fresh save after the post-session edits. It isn't in git, since save slots are personal.

## Bugs found during the session (details; the to-do list below has them in priority order)

1. **Gusty tiles never roll when a player moves.** `tile-event-gusty.js` calls `DP.TileCheckGate.request`, which throws on a non-GM client ("must be called on the GM client"), so a player-driven landing does nothing. The `forceMoveDirection: PUSH_BACK` flag on every Gusty tile hid this: dp-bootstrap (~460 / 533 / 808) treats any tile with a valid forceMoveDirection as FORCE_MOVE, so they pushed back with no roll. Live: flag cleared on all 4, plus a temporary GM-side watcher (wrapped `TileState.markVisited`, gone on reload). When the GM moved the party the check worked (Blanche led, fumbled, pushed back).
2. **Bimagus free Heal: no card.** Hina (5 MP) cast Bimagus (free Spell, `freeOfCost`, cap 60), then Heal on 3 targets: the card never came up. `target-survey.js` ~284 runs `affordableTargetCount` (the caster's CURRENT MP) on up-to-N ×T spells even for a `freeOfCost` grant; 5 MP < 10 → 0 targets. The comment there assumes a free spell never clamps. The cast itself is free (MP 35 → 35, verified). Live: MP raised to 35 for the cast, then back to 5.
3. **Icarus Wing doesn't give Flying on equip.** "Icarus Wing (gear skill)" grants via `apply_ae` with `ae_template_ref` = `Actor.t6E3CQ0pGxwLgXrn.Item.ozQ4YJCvDSGB1EBU.ActiveEffect.UPlyslcARePzFe6k`, an item on the EXFURSION party stash that no longer exists (same for `gs_mark` → `kRTxvw…`). Also check that `creature_equips_item` fires out of battle. Live: Flying AE copied onto Zarg with tags `buff, icarus-flying`; not verified that Fire damage removes it.
4. **Camp end stuck on black.** Phase stayed `sleeping` although the rest had finished (`rest:<each PC>`, `rest:shopRoster`, `rest:done` all true). `camp-ui-sleep.js` run(): perform() → 500 ms → `CAMP.Walk.morning()` → setPhase(REST_SAVE_PROMPT). The hang is in or right after `morning()`. Live: forced the phase; save + return to title then worked. setPhase should not depend on morning() resolving (timeout + log).
5. **Inner Wellspring can't be changed in the set-out lobby.** Blanche tried. By design the picker opens only at camp in Free Roam / Sleep lobby (`inner-wellspring.js` OPEN_PHASES) and applies at rest. Design call: allow set_out_lobby, or tell players to pick before sleeping.
6. **Gacha: Spectator stuck on the reveal summary.** The stream account stayed on Hina's ×10 summary after the roller dismissed it, with its music still ducked ("watch" hold). The summary closes only on a click inside the reveal, and `gacha-watch.js` onRemoteEnd ignores phase "watching". Live: clicked it via CDP.
7. **HP not clamped when max drops.** Keren 46/37 after swapping +5 Swimsuit (Armor Refinement +25 max HP) → Gevurah Robe. Max is right; current HP/MP should clamp when max falls (unequip, AE removal).
8. **Story tile greys too early.** Pit Road → Feeding Pit tile expired the moment the party stepped on it and pressed Back. `tile-event-story.js` expires every story tile on landing. Wanted: this one greys only when Rakshasa is defeated (a per-tile "expire when switch ON" option). Expired tiles still work, so it's cosmetic.
9. **Fishing panel opens on the GM over a Fabula Arcana duel spectate.** The fishing audience is angler + every GM, auto-opened. Host wants watching fishing to be opt-in (a callout / Watch like the gacha watch party), and no panel should auto-open over another open one (FA window, gacha, minigame). The angler's own panel stays automatic.
10. **Gevurah Robe + "Gevurah Robe (Passive)" have no AEs.** Is "+3 × targets extra spell damage" automated anywhere? Not checked in play.
11. **Gacha BGM not playing** during gacha play. The file loads (200), the Spectator can play it, and the GM's is at volume 0 because the GM's sliders are 0. Suspects: (a) by design watchers of someone else's wish get music ducked and no theme, i.e. silence; (b) `gacha-audio.js` fade race: stopTheme + startTheme run two rAF fades and the fade-to-0 can finish last while themeWanted is true (theme playing at volume 0); (c) rAF fades don't run in a background window.
12. **Passive cards stagger in later fights** (the first fight felt fast). Pacing in `director-passive-card-ui.js`: PLATE_WAIT 1500, CASCADE 90, SWAP 180. Suspects: plates lingering between fights, card state not reset, host build-up. **Data recorded** on GM + Spectator: `session-mode/perf-logs/2026-11-28-passive-cards-9225.json` / `-9224.json` (arrive / spawn / line / surface / round / turn events per battle #). That folder is on my PC; I'll send it if you take this one.
13. **Gacha: Spectator can't watch a player browsing** banners/exchange. Walk-up browsing is private by design; only wishes broadcast. Design call: a Spectator mirror (presence already sends `bannerId` on select).
14. **Gacha: gold spark with no 5★.** `gacha-fx.js` BURST spray always uses gold tints, the shake dust is gold/cream every shake, and the `.gfx-beam` gradient is gold, all whatever the rarity. Only the 3rd shake's rank burst is the real 5★ tell.
15. **Invoke Bond: action card still shows MISS** after the bond bonus turned it into a hit (Zarg vs Kirin). The result is right; the card doesn't re-render.
16. **Barrage: action card doesn't show the added target** (Zarg). The hit is right; same card-refresh family as 15.
17. **Unspent skill point badge stays** after Blanche spent her point at the title screen and loaded in. The point is spent correctly.

## Questions from players during the session (answered in chat)

- Keren: a list of every possible orbment → whispered the 37 augments by gear type (Weapon 19 / Armor 26 / Shield 20). Pricing was tried and dropped as too busy.
- Zarg: the Upgrade menu → whispered (Weapon 11 / Armor 8 / Shield 8, 2 × cost). Note: Zarg had already respecced out of Upgrade, so the menu no longer applies to him.
- Everyone: the Spell Fencer rework → a before/after changelog in chat, 5 Forget me Nuts each to re-spec.

## To-do list until the next session, by priority

How the user defines priority:
- **Critical:** a player tried to do something in play that they should be able to do, and couldn't.
- **Minor:** visual bugs and the like.

Before the next session:
- [ ] The usual pre-session checkup (slot 1 vs fresh save) + re-bless the maps the party touched.
- [ ] Real-table looks still owed from last week's pushes (see the 11-22 report).
- [ ] One server restart + GM boot (v1.0.707), which runs 5 migrations of 2026-11-29: hako-skeletal-key, hako-trinkets, icarus-wing-flight, bamboo-copter-flight, symbolist-wave1. Then one world commit and the Symbolist slot 1 patch (foundryvtt-03).
- [ ] Walk both monastery doors once in game (stay near the gate: walking on to the statue starts Asura's event).
- [ ] Checkup extras from the Asura readiness check (foundryvtt-d7, 11-29): **Blanche** is stored over max in the world (HP 193/182, MP 133/87; stored max can be stale, so look at the live sheet; the item 7 clamp only runs on a gear, effect or sheet change). Not re-checked here: Valley_Map013's blessed Hina token is missing, Valley_Map007 tile A8FxNTihukxgXCkZ has a blank state, and Monastery Road tiles mBs6oMpY2tF9FXfk and z5lt97xh76Ig34P2 hold disabled links to a deleted tile.

### 🔴 Critical: a player can't do what they should be able to

- [x] **1. Gusty tiles: the check must run for player moves.** Relay the Gusty event to the primary GM (like dp-links' `runCheck`), and guard dp-bootstrap so a Gusty tile is never turned into FORCE_MOVE by a stray forceMoveDirection. **Done 11-29 (foundryvtt-62), local main 302f5730, PUSHED v1.0.703:** player moves relay the check to the primary GM; Gusty is never FORCE_MOVE.
- [x] **2. Bimagus / Acceleration free spells: no MP cap on targeting.** Skip `affordableTargetCount` when the grant is `freeOfCost`; keep the `mpCapTargetCount` clamp. The host's rule: Bimagus is free. **Done 11-29 (foundryvtt-94), PUSHED v1.0.704:** Bimagus only; Acceleration pays its MP by its own text.
- [x] **3. Icarus Wing: Flying on equip.** Repoint the template refs (gs_grant, gs_mark) to effects that exist, on every Icarus Wing copy; check the equip trigger out of battle; check Fire damage removes the hand-made AE on Zarg. **Done 11-29 (foundryvtt-94), PUSHED v1.0.704.**
- [x] **4. Camp end hang** between rest and save prompt (Walk.morning). Timeout + log; the phase change must not wait on it. **Cause corrected:** foundryvtt-62 read the server log: not a hang, Hako's restock took about 61 s. **Done 11-29, local main cd708136, PUSHED v1.0.703:** restock in bulk writes, bed step limited to 10 s, "Resting…" note after 15 s.
- [x] **5. Inner Wellspring in the set-out lobby** (design call: allow it, or the "pick before sleeping" hint). **Done 11-29 (foundryvtt-62), local main c96ee8a2, PUSHED v1.0.703:** allowed in the set-out lobby, applies at once.
- [x] **20. Skill Points spent at the title screen before a load are half undone.** Blanche spent 2 (Entropist 2, Absorb MP SL 2), then the slot was loaded. A load restores the actor's props (`skill_point`, `class_list`) but keeps live items and their levels (`ITEM_STATE_PROPS` = isEquipped + item_quantity), so the points came back and the skill stayed. Blanche is now Entropist 1, Absorb MP SL 3, 2 unspent points. Replaces 18: that badge was right. **Done 11-29:** a load now also rolls back class-skill levels, per-level choices, and skills the level-up system granted after the save (new `levelupGrant` item flag, a copy kept in the stash). Blanche corrected to Entropist 3, 0 points, in the world and the host's slot 1.
- [x] **32. Abandoned Monastery: no way in to Asura.** (foundryvtt-d7; the links re-checked on a copy.) The party is about to enter Valley_Map016, but none of its tiles or regions leads to the Interior (Valley_Map017, `YnGINTK5qxtt0rnO`), where "Asura's Challenge" is, and the Interior has no exit tile. No macro, journal, actor or setting names the Interior; scenes name it only in `sceneNetwork` lists. Workaround: the GM activates the scene and moves the party. The fix also needs the host's slot 1 patched. **In progress:** the user gave it to the "Abandoned Monastery teleporter task" session (11-29). **Done 11-29, PUSHED v1.0.707 (world) + the host's slot 1:** a door in at the lit doorway and a door out at the Interior's south gate, both with a confirm. Not walked in game yet.

### 🟠 High

- [x] **6. Gacha: the Spectator closes its reveal** when the roller's END arrives. **Done 11-29 (foundryvtt-6e), local main 839c6465, PUSHED v1.0.703:** the Spectator closes on the roller's END or drop-out (mid-reveal: jumps to the summary, closes 4 s later).
- [x] **7. Clamp current HP/MP** when max HP/MP drops. **Done 11-29 (foundryvtt-94), PUSHED v1.0.704.**
- [x] **8. Story tile "expire when switch ON"** option (the Pit Road → Feeding Pit tile greys on the Rakshasa win). **Done 11-29 (foundryvtt-62), local main 7b9b95b9, PUSHED v1.0.703:** "Expire when switch is ON"; Pit Road set in the world (24e413b5) and the host's slot 1.
- [x] **9. Fishing spectating opt-in**, never auto-open over another open panel. **Done 11-29 (foundryvtt-6e), local main 839c6465, PUSHED v1.0.703:** GMs get a Watch call-out, players get it at camp spots or when another window is up, the Spectator is automatic but waits.
- [x] **10. Gevurah Robe automation** check (+3 × targets spell damage). **Checked 11-29 (foundryvtt-94):** already automated, no change.
- [x] **11. Gacha BGM:** fix the fade race (one tween, cancel the old one) and decide whether watchers hear the theme. **Done 11-29 (foundryvtt-6e), local main 839c6465, PUSHED v1.0.703:** watchers and Spectator hear the theme; the volume was curved twice. foundryvtt-6e found no fade race.
- [ ] **21. Author Zarg's Symbolist kit** (no automation): Symbolism SL 2 (create a symbol: Inventory action, 2 IP, SL + 1 active), Symbol of Metamorphosis, Truth, Forbiddance, Rebirth. **Wave 1 PUSHED v1.0.706 11-29 (foundryvtt-03):** Symbolism and Zarg's four symbols, with animations. Still owed: GM boot, world commit, slot 1 patch. The item was extended to the whole class (19 symbols, class + heroic skills); later waves open. **Waves 2-3 (15 symbols, class + Heroic skills) are built on branch feat/symbolist (f0efbddb), NOT merged:** 421 Forge clips not uploaded, simulate regression compare not run, one 150 s runner timeout not traced, host review owed.
- [x] **22. Giving a skill level back must give back its Facet.** The give-back picker exists (a7d877b1), but `facetGrantCount` in class-registry.js only recognises the words "see Facet". Hexer's Curse Magic says "see the Facet", so it grants 0 and never asks: Hina refunded Hexer and kept Symptom Shift. The same wording gap affects Illusionist Magic, Pases, Pirate Gadget and Six Shooter, on taking a level as well as giving one back; also check Chrolomancy (Floralist) and Gadgets (Tinkerer). **Done 11-29:** the wording check covers Hexer, Illusionist, Matador, Pirate and Floralist (Gadgets grants no Facets, so it needs nothing). Symptom Shift removed from Hina. Not covered: Six Shooter (6 bullets on the first level, 1 after, which a fixed count cannot express; no party member has it).
- [x] **23. Keren had 49 class levels at character level 48** (48 at 47 before the session; on 11-22 three Spell Fencer levels were bought where the save shows 2 points; the source of the extra point was not found). **Done 11-29:** the latest level, Bladework (Spell Fencer 4), taken back; now 48.
- [x] **24. Skeletal Key: confirm the pick, main controller only.** Last session a player picked an item by accident while the party was still choosing from a treasure chest; the game moved on at once, with no way back. Wanted: the key opens the roulette picker as now; only the main controller can pick (add that gate if it isn't there already); everyone else watches and can still read what each item does, and the party tells the main controller what they want; a pick opens a second confirmation (confirm / go back) before anything is awarded. Code: `treasure-roulette/` (`treasureRoulette-pickerUI.js`, `treasureRoulette-skeletalKey.js`). **Done 11-29, PUSHED v1.0.707:** no timer; only the main controller picks (a GM after Take over); the confirm shows the full item card, and Enter / Escape go back; watchers see the item under consideration. 47 of 47 checks with four clients. Real-table look owed.
- [x] **29. Warning Shot's "deal no damage" still lets later flat bonuses through.** Found on the VOD: Zarg's High Speed attack on Rakshasa, Warning Shot accepted, 8 damage dealt. `buildPerTarget` (action-profile.js) folds the accepted damage ops in item order: Warning Shot (×0), then Giant Killer (+4, Elite = 2 soldiers). Reproduced in the runner: ×0 then +4 = 4, the other order = 0. The 8 fits the bow's Light form on Rakshasa (Light VU ×2); not confirmed from a battle log. By reading the code, the same leak applies to any flat add listed after Warning Shot (Rakshasa Armor +5), to `damage_taken_increased_*` (added after the ops) and to final-stage bonuses. RAW: Giant Killer needs an attack that deals damage. Fix: a hit carrying an outgoing ×0 / set 0 op ends at 0 whatever the order, later bonuses are skipped, and those passives show no card.

### 🟡 Medium

- [ ] **12. Passive card stagger in later fights:** read the recorded data, battle 1 vs later (arrive → spawn delay, plate time, live count).
- [ ] **13. GM host performance** (carried over, to-do #11 of 11-22): compare early vs late samples in `session-mode/perf-logs/2026-11-28-perf.jsonl`.
- [x] **14. Gacha: Spectator mirror of a player's browsing** (design call). **Done 11-29 (foundryvtt-6e), local main 839c6465, PUSHED v1.0.703:** the Spectator mirrors the first browsing player, never a GM.
- [x] **25. Hako can sell a Skeletal Key:** add it to the consumable loot roll of Hako's shop. (The shop pool is saved in slots, so check whether slot 1 needs the same change.) **Done 11-29 (foundryvtt-6e), local main 839c6465, PUSHED v1.0.703:** a restock rule, 50% per Rest, 1 in stock, 1,500 z. Needs a GM boot (migration 2026-11-29-hako-skeletal-key) + world commit. Also fixed with Batch C (PUSHED v1.0.703): buying the last of a listing deleted it, so Hako's sold-out consumables never refilled; a shop listing with a baseQty now stays at 0 (itemTransferCore.js).
- [ ] **26. Fast Travel destination picker: easier to find a map.** Players have trouble finding the right map. Dungeon and Town tabs get a sub-tab list on the left of the panel, one per area (Valley of the Dragon, The Wyrmwood, ...), in place of today's horizontal headers inside one panel. Plus dynamic relevance: the area the party is in comes first (in Valley of the Dragon, that area is listed first). Code: `dungeon-pathing-system/dp-fast-travel.js`.
- [x] **33. Asura's outcome switches** (design call, foundryvtt-d7, not re-checked): Asura's event sets only "Asura Spared" / "Asura Defeated"; Rakshasa's also records Swayed / Enraged / Fearful / Neutral. **Closed 11-29, no change (user):** intended; the events need not offer the same outcomes.
- [ ] **28. Author 3 text-only weapons the party got on 11-28** (all in the stash, nobody wears them yet; world item + stash copy + host slot 1):
  - **Beowulf** (Heavy): 5 extra damage to Monsters. Same shape as Forest Hatchet (Passive), which is automated.
  - **Rocket Punch** (Brawling): may attack at Ranged range; when attacking, may unequip it to perform the Equipment action as a Free Action. Encyclopedia Strike already does the free Equipment action. The party already had a copy before the session.
  - **Therion Ripper** (Brawling): extra damage = Akromorphosis SL, Category matches the bearer's unarmed strikes, benefits from Greater Akromorphosis. Needs the Mutant class, which no party member has, so lowest of the three.

### 🟢 Minor

- [ ] **15. Gacha: colour the burst, dust and beam by the best rarity** (gold only for a 5★).
- [x] **16. Action card: refresh hit/miss after Invoke Bond.** **Done 11-29 (foundryvtt-94), PUSHED v1.0.704.**
- [x] **17. Action card: refresh targets after Barrage adds one.** **Done 11-29 (foundryvtt-94), PUSHED v1.0.704:** also Barrage-then-Bond dropping the added target.
- [ ] **27. Player Study card to match the monster one.** Alt-hover / Alt-click on an ally still shows the older look; bring it up to the flair of the updated monster Study card. Code: `battle-director/unit-inspect/`.
- [x] **30. Action card: the Accuracy total is cut off** (VOD: Rakshasa's Severing Verdict, 5 + 5 + 12 = 22, shows as "2"). `.fud-bf-acc-row` in action-card.js is one line that can't wrap or shrink, so a wide roll pushes the total past the card edge. Fickle rolls already have a fix of the same kind. Check the other card rows too.
- [x] **31. Action card: Resonance shows as a keyword badge** above Spellblade Rhapsody's text. It is a resource, so no badge; the Resonance word in the sentence gets its icon before the label and keeps its hover. Code: `parseEffectDescription` (action-card.js), `keyword-registry.js`.
- [x] **18. Unspent skill point badge:** not a badge bug, see 20.

### 💡 Ideas (not requested)

- [ ] **19. An in-game orbment / Upgrade catalogue** in the party menu, since players asked for both lists in chat.
