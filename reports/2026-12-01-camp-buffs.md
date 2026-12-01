# Camp activity buffs: every one works in Battle Director and outside battle

For: sarunphat. Touches `skill-effects.js`, `state-handlers.js`, `skill-picker.js`, `apply-damage-core.js`, the
dungeon tile engine, held statuses, the healing menu, Rituals and the Check Requester.

## What was wrong
- **Pep Talk** cancelled any GM-side actor update that raised MP. A rest writes HP and MP in one update, so
  the holder lost the HP too. A player's "No" dropped the MP as well.
- **Daydream** cancelled the HP write while the Battle Director carried on as if it had landed.
- **Training** read `effect.statuses` as an array (v12: a Set) inside an async `preCreate` hook, so it never
  asked and could never cancel.
- **Double Portion**, **Massage**, **Planning**, **Sleep Soundly** and **Curse** had no reader at all. **Combat
  Lesson**, **Martial Practice** and **Magic Lesson** were read only by the old chat cards and Spell macro.
- **Meditate**, **Mending** and **Sing** were placeholders that could be picked.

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

- Combat Lesson (attacks, offensive spells) and Planning (Study) are reaction cards that add to the total.
  Planning is also a button on a Check Requester panel: leading a Group Check, or an examine Check (by its
  label, or INS + INS).
- Martial Practice is a reaction card on an attack: pick extra enemies up to Multi N. Backing out or
  cancelling the card keeps it.
- Sleep Soundly is a card at the start of your turn: a free Equipment, Hinder or Inventory action.
- Magic Lesson: the taught spell is in the Spell list with its uses left, and in the healing menu if it heals.
- Curse lands by itself at conflict start on one enemy Villain: one of Slow / Dazed / Weak / Shaken, or one of
  Enraged / Poisoned, or one of each. Immunities are skipped; with nothing left it waits.
- Meditate (-30 MP, Rituals too), Mending (Shield = level / 2, keep the higher) and Sing (one die size up until
  the end of the next rest) are built. Gathering puts real ingredients in the bag.
- "Dark Blade" and "Weapon Master" now match their classes. Descriptions show the scaled results.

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
- Waves 2-3: reaction rows are built in `camp-buffs-rules.js` and stamped on the effect by the activity.
  `state-handlers.js`: curse sweep at conflict start, Magic Lesson spend in RESOLVE, `_campSpendOnConfirm`
  for Martial Practice, and an accuracy override on a Study is folded into its roll (it has no target rows).
- Removed: `daydream-hp-hook.js`, `martial-practice-hook.js`, the Pep Talk and Training hooks, their sockets
  and constants.
- One question per player at a time: `remotePick` matches a reply by user, not by request, so two open
  picks to one player can answer each other. Worth fixing there some day.

## Tests
Unit 23/23; the module's suite fails the same 5 files as main. Private real server, GM + Hina's player:
damage, recovery, status and healing-menu questions, trap, healing tile, debuff tile, a full rest, and a
Battle Director fight (turn-start recovery, damage, statuses, a cast with Massage); for waves 2-3 a Curse on a
Villain, Sleep Soundly's window, Combat Lesson + Martial Practice on one attack, the multi-target picker and
its back-out, Planning on Study and on a Group Check, a taught spell with Meditate, a taught Heal in the healing
menu, Gathering, Mending and Sing.

Not covered: a monster's own turn inflicting statuses (its effect chain was run directly), travel hazards, a
Ritual with Meditate, two GMs, the camp minigames end to end.

Known: cancelling Sleep Soundly's free action still spends the use, as with every free action. Midnight Oil
stays a chat message (there is no project system to write to).
