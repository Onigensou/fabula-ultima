# Camp buffs, wave 1: Training, Daydream, Double Portion, Pep Talk, Massage

For: sarunphat. Touches `skill-effects.js`, `apply-damage-core.js`, the dungeon tile engine, held statuses
and the healing menu.

## What was wrong
- **Pep Talk** cancelled any GM-side actor update that raised MP. A rest writes HP and MP in one update, so
  the holder lost the HP too. A player's "No" dropped the MP as well.
- **Daydream** cancelled the HP write while the Battle Director carried on as if it had landed.
- **Training** read `effect.statuses` as an array (v12: a Set) inside an async `preCreate` hook, so it never
  asked and could never cancel.
- **Double Portion** and **Massage** had no reader at all.

## What changed for the table
- The holder's player is asked at the moment the buff matters: in the command drawer during a battle, in a
  picker outside one. "Not now" never spends it; "Not this battle" mutes it until that battle ends.
- A usable buff is a Ready chip on the battle HUD.
- Massage is a reaction card in the hand when an action costs MP (the card shows `5 MP → 3 MP`). In the
  healing menu it is a question. Rituals pay on their own path and are never asked.
- Training: one charge covers every status of one action. It never blocks a status you caused yourself,
  equipment-managed standing effects (`directorPermanent`), or a row that ignores immunity.
- Daydream: damage, and HP loss from somebody else's effect. Not HP you pay. Not asked when the hit is
  lethal either way.
- Double Portion / Pep Talk: not asked when the recovery already fills the pool. A rest never asks.

## Code (v1.0.719, branch feat/camp-buffs)
- `camp-system/camp-buffs-rules.js` (pure): flag readers, numbers, Training's rule, Massage's reaction row.
  `camp-system/camp-buffs.js`: asking and spending; also `FUCompanion.api.campBuffs`. Tests:
  `camp-buffs.test.mjs`. The buff flags are unchanged, so buffs already on a sheet work as they are.
- `skill-effects.js`: Daydream in `resolveDamageReactions` (before Symbol of Sacrifice); Double Portion /
  Pep Talk in `grantApply` and the absorb branches; Training in `apply_ae` (after immunity, trade, grapple
  cap and chance) and `transfer_ae`. `applyDamageToTarget` re-reads HP after a question, so a heal that
  lands meanwhile is not overwritten (`let curHp`; the source-text check in `deferred-followups.test.mjs`
  follows).
- `apply-damage-core.js`: `applyToActor` now asks from a dry run, then calls `applyCore`. Pass
  `campDecision` (null included) to skip the question, as traps and healing tiles do.
- `healing-socket.js`: a `T_HOLD` frame keeps the requester waiting while a player is asked.
- Removed: `daydream-hp-hook.js`, the Pep Talk and Training hooks, their sockets and constants.
- One question per player at a time: `remotePick` matches a reply by user, not by request, so two open
  picks to one player can answer each other. Worth fixing there some day.

## Tests
Unit 17/17; the module's suite fails the same 5 files as main. Private real server, GM + Hina's player:
damage, recovery, status and healing-menu questions, trap, healing tile, debuff tile, a full rest, and a
Battle Director fight (turn-start recovery, damage, statuses, a cast with Massage).

Not covered: a monster's own turn inflicting statuses (its effect chain was run directly), travel hazards,
two GMs.

## Still broken, next waves
Combat Lesson, Planning, Martial Practice, Sleep Soundly, Magic Lesson, Curse; Meditate, Mending and Sing
are placeholders.
