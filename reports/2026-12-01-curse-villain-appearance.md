# Curse lands when a Villain appears, in a battle or not

For: sarunphat. Follows 2026-12-01-camp-buffs.md. Touches the Fabula Ledger, held statuses, the exploration
damage tick and the Affliction opportunity.

## What was wrong
Curse (v1.0.719) only looked at battle start, and only at the sheet's Villain checkbox. Four actors have it
ticked; the ledger's own Villain status and unmarked Champions were missed.

## What changed for the table
- Curse lands when the ledger sees a Villain: in view, Theatre, event, cameo, reveal or a battle. It does not
  depend on the Fabula Point (visit cap, already paid).
- Villain = ledger status Villain, or the checkbox, or the GM saying so (confirming an unmarked Champion,
  Villain Entrance, cameo, Auto-pay). Neutral and Never are never cursed.
- Outside a battle the debuffs are held until the Villain's next battle, then become normal conditions. A line
  shows on every screen: "Hina's curse takes hold of Geist: Slow!"
- Affliction (opportunity) asks Training. Damage ticking while exploring (Virus) asks Daydream, with a "Not on
  this map" answer.

## Code (v1.0.720, branch feat/camp-buffs)
- `fl-ledger.js`: `Hooks.callAll("fabulaVillainAppeared", { actorId, source, tokenName, inBattle, confirmed })`
  on the primary GM. Anything may listen; the listener decides who counts.
- `camp-buffs.js`: `isCurseVillain`, `landInStory`, `sweepCurses` (+ `onlyActorId`, `confirmed`). A report during
  a battle waits for the conflict-start sweep; a guard keeps one curse from landing twice.
- `held-status.js`: when an unlinked token converts a held status, the world actor it came from lets go of it,
  or the next battle's token would inherit it again. This applies to every held status, not only Curse.
- Rules and tests: `camp-buffs-rules.js`, `camp-buffs.test.mjs`.

## Tests
Unit 25/25; the module's suite fails the same 5 files as main. Private real server, GM + Hina's player: an
unmarked Champion before and after the GM's answer (exploration, player camera), a second appearance past the
paid point, past the visit cap, Never, Neutral, cameo, reveal, the checkbox, a held curse entering a battle on
two unlinked tokens, a ledger villain without the checkbox at conflict start, a mid-battle confirm, Affliction
by a foe and by oneself, three exploration ticks.

Not covered: Theatre portraits and the Villain Entrance event (same ledger entry point), two GMs (if the
battle host is not the primary GM, a mid-battle confirm does not land a curse).
