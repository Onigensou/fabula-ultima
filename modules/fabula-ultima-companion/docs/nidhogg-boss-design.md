# Nidhogg — Boss Design Notes

**Status:** DESIGN DRAFT, started 2026-11-10. Nothing built. Sections marked
**PROPOSED** wait on a ruling from the user. **RULED** means the user decided it.
The user's first round of rulings came in on 2026-11-10 (§1–§4, §7).
**Secret boss.** He does not change the course of the main quest.
**Arena:** `Valley_Battlemap003` "The Great Seal (Battle)" (`7zYxzBQAw6FkcIyM`): a green
sealing circle on a dark cavern floor. The same scene hosts The Great Seal's random
battles, which stay on Lightning Crystal.
**Conflict event:** Soul Tithe (RULED 2026-11-08), see [soul-tithe-design.md](soul-tithe-design.md).
**Naming — RULED (2026-11-11):** the crystal IS Nidhogg, his actual body. Its actor / token is named **Nidhogg**. The
sections below were written when "Nidhogg" meant the dragon sprite and the crystal was "the Sealing Crystal"; read
"the Crystal" as Nidhogg's body and "Nidhogg (the dragon)" as the form that fights (its own name still open). Code keeps
its internal names (`scripts/sealing-crystal/`, flag `sealingCrystal`, defeat style `crystal_death`); what a player or
the GM reads says Nidhogg (the defeat style reads "Nidhogg's crystal body shatters").

---

## 1. Concept — RULED (2026-11-10)

The fight has two parts:

- **Nidhogg**, the dragon sprite. The thing that fights.
- **The Sealing Crystal**, drawn in 3D (not a sprite) with pixel FX. The thing that has
  to break.

**Destroying the Crystal wins the battle.** While Nidhogg is on the field the Crystal is
hidden and cannot be reached. **Each time the party defeats Nidhogg, they get one round
against the Crystal.** Then Nidhogg returns and the cycle repeats.

```
 ┌──────────────── Dragon phase ────────────────┐      ┌── Crystal Round ──┐
 │ Nidhogg fights. Crystal hidden.              │      │ Crystal exposed.   │
 │ Soul Tithe running.                          │      │ Party only acts.   │
 │                         Nidhogg reaches 0 HP ├─────►│ Crystal HP sticks. │
 └──────────────────────────────────────────────┘      └─────────┬─────────┘
            ▲                    Nidhogg returns at round end     │
            └─────────────────────────────────────────────────────┘
                           Crystal at 0 HP at any point → VICTORY
```

---

## 2. The loop, beat by beat — RULED (2026-11-10), edge cases PROPOSED

### 2a. When does the Crystal Round happen? — RULED

**Nidhogg reaches 0 HP → transition animation → a new round starts at once, with the
Crystal.** Any turns left in the round he fell in are lost. That is deliberate: the party
manages the round themselves if they don't want to waste them (for example, land the kill
late in the round, after the others have acted).

(Weighed and not taken: expose the Crystal at once for the rest of the round plus the
next; let the round play out and make the next one the Crystal Round.)

### 2b. Soul Fragments — RULED

**Every Soul Fragment is destroyed the moment Nidhogg reaches 0 HP**, and their destroy
animation plays as part of his transition. Thematic (his hold on their souls breaks with
him), and it clears the field so the party can focus on the Crystal.

RULED 2026-11-10: the destroy follows the ordinary Soul Tithe destroy rule, so each
owner gets their stolen Max HP back plus the same amount of current HP.

### 2c. The beats in order — RULED (2026-11-10)

When Nidhogg reaches 0 HP:

1. The action that dropped him finishes resolving (other targets of a multi-target
   attack still take their damage, its reactions settle).
2. **Transition**: Nidhogg's fall, every Soul Fragment destroyed (refunds paid), the
   Crystal rises out of the seal. One combined sequence.
3. The current round ends **without** its round-end beats (no `round_end` reactions,
   no Soul Tithe lock or Calling). A Soul Tithe lock here would spawn fresh fragments
   straight into the Crystal Round, against ruling 2b.
4. A new round starts: the **Crystal Round**. The round banner announces it.

At the end of the Crystal Round:

1. Ordinary `round_end` reactions.
2. Soul Tithe: nothing to Call (no fragments). **Soul Tithe is suspended while
   Nidhogg is down**, so no lock either. Nothing on the field can wound the party
   in the Crystal Round anyway, apart from their own HP costs.
3. **Nidhogg returns** (§3), the Crystal sinks back (exposed → hidden).
4. Round banner: a normal round.

### 2d. Rulings to confirm — PROPOSED

| Case | Proposed ruling |
|---|---|
| Who acts in the Crystal Round | Only the party, each PC with all their turns. Nidhogg and the fragments are gone and the Crystal takes no turns: a round with an empty enemy side, so no Free Round machinery is needed. |
| Crystal HP | Persists across the whole fight. Damage never heals. |
| Crystal fights back | No (v1). It is an object: no turns, immune to statuses. |
| Crystal defenses | DEF / MDEF 16/17 (placeholder), vulnerable to all nine damage types, every weapon 100 % (§4b). **HP 1300 for now** (user 2026-12-05: "Maybe 1300 for now?"; build in progress: write 10 of `_author-nidhogg-army-phase.mjs`, not yet in the world; a 1200 trial was on disk before it). Before that HP 1500 (RULED user 2026-11-29; was 2000 earlier the same day: measured Crystal Rounds average about 410 damage, about 720 with nobody down and the minion alive, and no Zero Power bursts: tools/handoffs/nidhogg-balance-sim-run8-2026-11-29.md); before that 2000 ('for now'; raised after a per-character damage analysis put the party at about 900 in one all-in Crystal Round and about 330 per round on the dragon: tools/handoffs/dps-*-2026-11-29.md); was 900 (RULED, user, 2026-11-28). Immune to statuses, like the Soul Fragment. |
| Nidhogg's fall counts as a defeat for on-defeat skills | Yes. It is a real 0 HP. |
| Statuses and buffs on Nidhogg when he falls | Cleared. He comes back fresh. |
| Nidhogg falls to a `round_end` effect (a DoT) | Same transition; the next round is the Crystal Round. |
| Nidhogg falls in an Ambush Free Round (round 0) | Same transition; Round 1 is the Crystal Round. |
| The Crystal breaks | Victory at once, mid-turn. |
| The party is wiped | Defeat, as usual. |
| EXP / Zenit | Paid once, at victory. A fall pays nothing. |
| Camera moves in the transition | The user's call, as always (no camera work until asked). |

---

## 3. Nidhogg's return — RULED (2026-11-10): full HP + crack escalation

Options:

| Option | Each return | Read |
|---|---|---|
| **Full HP, kit escalates with the Crystal's cracks** ⭐ | Full HP. When the Crystal passes 75 / 50 / 25 % HP it cracks, and each crack unlocks a harder Nidhogg pattern. | Ties the two halves together: hurting the Crystal is what makes the dragon angry. Readable on screen (the cracks ARE the phase indicator). |
| Full HP, same kit | Each cycle is the same fight, only Soul Tithe gets worse. | Simplest. Can feel repetitive by cycle 3. |
| Decaying HP (e.g. 100 → 70 → 50 %) | Each dragon phase is shorter. | Counters the Soul Tithe snowball, so the fight speeds up toward the end. Pairs with either kit option. |

**Ruled:** full HP + crack-stage escalation. Nidhogg's HP pool is sized by sim so that a
dragon phase is 2–3 rounds. Decaying HP stays in reserve if the sims show the Soul Tithe
snowball makes cycle 3 unwinnable.

---

## 4. Nidhogg — who he is, and his kit

### 4a. Lore — RULED (2026-11-10)

Nidhogg was the **king of dragons** in the age of dragons. He was sealed inside the
Sealing Crystal by an alliance: a human king, a dragon slayer, and, in secret, the dragon
**Fafnir** herself. Many lives were sacrificed to seal him, and once he could be contained
for good, everyone left him be. The party has unknowingly released a piece of the seal; now
they must destroy him for good, or he will come back to haunt the world.

**His in-game description only touches the surface:** *the king of dragons, whose soul is
sealed inside a red crystal made of dragon slayer blood and bone.* The alliance and
Fafnir's part stay out of the game text.

For the visuals: the Crystal is his prison and his soul is the green flame inside it.
Nidhogg on the field is what has escaped of him; when he falls, it is drawn back in.
Breaking the Crystal frees nothing: it destroys the soul.

### 4b. Stats — RULED in part (2026-11-10)

| Stat | Value |
|---|---|
| Level | **60** (past the game's level cap of 50, on purpose) |
| Attributes | MIG / DEX / INS / WLP all **d12** |
| HP / MP | **600 HP** (RULED (user, 2026-12-06): 600 HP per dragon phase, was 700; to shorten the fight). Previously **700 HP** (RULED user 2026-11-29: 'for now'; raised after a per-character damage analysis put the party at about 900 in one all-in Crystal Round and about 330 per round on the dragon: tools/handoffs/dps-*-2026-11-29.md); was 600 (RULED 2026-11-28), 1500 from 2026-11-11 / **400 MP** (placeholder, pending the balance sim). Reason on record: five seeded full fights at 1500 (Crystal 2500) never brought him down once; after the cut and the changes below he falls once per fight in 5 of 5 (see "Balance runs", §5). |
| Rank | **the highest there is**: Champion, at the 🌟 Super Boss tier (champion rank, unfair budget, optional/secret; see [hako-superboss-design.md](hako-superboss-design.md)) |
| Turns per round | **4** (`activation: 4`) |

**The dragon actor exists (2026-11-11, uncommitted):** **🌟 Nidhogg, Dragon King** (`UfL16aNJqFM6Zw55`,
folder Current Dungeon), the name the user chose for the form that fights; the crystal body stays "Nidhogg". Sprite =
the user's `worlds/fabula-ultima-2/assets/Beastiary/Nidhoggr_Standard.png` (859 × 837, drawn facing left like every
sprite; enemies are mirrored to face right in battle). A SHELL: no skills, no action pattern, no entrance or defeat
style yet. Built by `tools/fvtt-playwright/scripts/_author-nidhogg-dragon.mjs` (idempotent) as a clone of ⭐️ Fafnir with
every item, effect and table dropped and every Fafnir value reset.
- Ruled: L60, d12 ×4, Champion, 4 turns, **600 HP** (RULED (user, 2026-12-06): 600 HP per dragon phase, was 700; to shorten the fight). Previously **700 HP** (RULED user 2026-11-29: 'for now'; raised after a per-character damage analysis put the party at about 900 in one all-in Crystal Round and about 330 per round on the dragon: tools/handoffs/dps-*-2026-11-29.md); was 600 (RULED 2026-11-28), 1500 before, 400 MP (**PLACEHOLDER, pending
  the balance sim**).
- **Damage affinities (RULED, user, 2026-11-29; before that all neutral):** weak to **Light**; immune to **Poison**;
  resistant to **Dark** and **Fire**; the other five neutral. **Weapon efficiency (RULED, user, 2026-11-29):** Spear
  150 %, Heavy 125 %, Bow 125 %, Dagger 75 % (first set to 50 %, eased the same day); every other weapon 100 %. Note for the reader: weapon efficiency applies
  **before** the element, so a Light spear attack is tripled; Keren's Dark dagger deals about 38 %.
- Placeholders of mine, NOT ruled, all **pending the balance sim**: Init 16, DEF/M.DEF +6/+6
  (Hilde-Fafnir's, the highest-level champion; authored DEF/MDEF 18/18), Boss + Villain on, 10 Ultima Points, Zero gauge 6,
  6000 zenit, traits "King of Dragons, Dragon, Sealed Soul", study text = the ruled description (§4a).
  (Status stances are no longer a placeholder: see the 2026-11-27 and 2026-11-28 rulings in §4c.)
- The Sealing Crystal (`nR6asin3do1U1eLj`, **1500 HP** (RULED user 2026-11-29; was 2000 earlier the same day: measured Crystal Rounds average about 410 damage, about 720 with nobody down and the minion alive, and no Zero Power bursts: tools/handoffs/nidhogg-balance-sim-run8-2026-11-29.md); before that 2000 ('for now'; raised after a per-character damage analysis put the party at about 900 in one all-in Crystal Round and about 330 per round on the dragon: tools/handoffs/dps-*-2026-11-29.md); was 900 (RULED 2026-11-28), 2500 before, 0 MP, DEF/MDEF 16/17) is
  authored **vulnerable to all 9 damage types**, every weapon 100 % (unchanged by the 2026-11-29 affinity ruling): a
  **PLACEHOLDER** for the type spread and DEF/MDEF, pending the balance sim.
- Token: 1.5 × 1.5 grid, scale 5 (Fafnir's), linked, hostile, auto sprite shadow on. Visible size 824 × 802 scene px =
  Fafnir's width, taller than Fafnir (618), about 4.7× a PC (~170 px); the crystal is ~3× a PC.

### 4c. Kit — USER-LED (2026-11-19)

**Ruled 2026-11-19:** the user gives the moves **one at a time**; nothing is authored from a draft. Dropped: **no
Devour**, and **no extra move unlocked per crack stage** (the draft's King's Roar / Soul Harvest / 5th-turn set). The
moves the user hands over are recorded here as they come.

Moves (in the order given):

1. **Call of the Master** (given 2026-11-19). Skill Action. Accuracy MIG + WLP + 8 (RULED, user, 2026-11-28; was +10).
   Damage HR + 30 Poison (RULED, user, 2026-11-28; was HR + 20).
   Overflow. Each HIT target has Soul Tithe activated on it right after the damage lands. Visual: he roars and a
   wave of green energy spreads across the field; targets that are hit turn green as the Soul Tithe animation is
   applied to them. AI: only on his first turn of each round, and only when no player's Soul Fragment is in the
   battle. Targets: All Enemy. Ruled 2026-11-19: vs **M.DEF**, **Range**; the fragment rule is **AI-only** (the GM's
   manual pick is never greyed out).
2. **Soul Master** (given 2026-11-19). Passive. A creature hit by Nidhogg's attack (whatever damage it takes, even
   none) loses its Poison resistance / immunity / absorption until the end of the round. Ruled: "attack" = any of his
   offensive actions that HITS (Call of the Master counts); the strip applies to his LATER attacks only, not to the
   attack that caused it. A Poison vulnerability is kept (reading). Ruled 2026-11-19: the strip **ends when he
   falls** (it does not carry into the Crystal Round, unlike other round effects).
3. **Claw** (given 2026-11-19). Attack. Accuracy MIG + DEX + 7. Damage HR + 40. Up to 2 enemies, Multi (2). Bleed.
4. **Tail Stab** (given 2026-11-19). Attack. Accuracy MIG + INS + 5. One enemy. Damage HR + 30. Applies Grappled
   when the accuracy beats the target's defense by 5 or more (the existing keyword for this).
   Both vs **DEF**, **Melee** (ruled 2026-11-19).

5. **Soul Devour** (given 2026-11-19). Skill. Target: one Soul Fragment. Destroys it and restores MP equal to
   **twice the fragment's Max HP**. A fragment destroyed this way does **not heal** its owner: ruled 2026-11-19 the
   owner gets their **Max HP back** (no longer Soul-Torn by it) but **no current HP**. AI: only when his MP is
   below 100, at most once per round, targeting the fragment with the highest Max HP.
   **2026-12-04 (user ruling): the target needs Max HP 50 or more** (`target_eligibility` gains `&& TARGET_MAX_HP >= 50`), so a devour restores at least 100 MP. The AI row is unchanged: it drops out when no fragment qualifies. BUILD IN PROGRESS, not yet in the world.
   **2026-12-04 (user ruling: "Only Nidhogg own, non-offensive moves like Soul Devour and Soul Confluence."): while Army of the Damned is in effect, the devoured fragment is left standing at 1 Max HP / 1 HP** (its owner gets the rest of their Max HP back; the MP gain is unchanged). Row option `remnant=armyOfTheDamned` on the destroy row. BUILD IN PROGRESS, not yet in the world (handoff `tools/handoffs/army-p3-R.md`).

6. **Wailing Breath** (given 2026-11-19; **REWORKED 2026-12-05 into a two-step move, BUILD IN PROGRESS, not yet in the world**: spec
   `tools/handoffs/wb-inhale-spec.md`, engine `tools/handoffs/wb-S3a.md` / `wb-S3b.md`, author script
   `tools/fvtt-playwright/scripts/_author-nidhogg-wailing-breath.mjs` (written, not run), handoff `tools/handoffs/wb-S4.md`).
   Original (2026-11-19): Spell, 200 MP, always hits, 300 Poison, 1 target, **Massive** (the damage is divided equally
   among the targets; an untargeted player can choose to join as an extra target by playing the reaction card put in
   their hand). Gate ruled 2026-11-24 ("WB unlock <=50% intended"), then 2026-12-04 by Crystal count: from the 2nd dragon phase
   (`BOSS_CYCLE >= 1`).
   **Rulings (user, 2026-12-05), verbatim:** "Let's tie it to the Fragment. Inhaling target fragment with highest Hp, and the
   damage scale with the remaining Hp. ... maybe 150 + fragment current Hp at release." / "On his next turn. Between
   resistance + cutting down the soul fragment Hp + sharing. They can massively cut the damage down." / "Option 2" (a Nox
   Servant's fragment MAY be inhaled; the breath then targets the non-Servant PC with the highest current HP).
   **Ruling (user, 2026-12-05, verbatim), simplifying the target:** "Can you use active effect to mark fragment owner? Or you can
   drop the target must be associate to the fragment to simplify the implementation." Lead's decision: **drop the owner
   association.** "Option 2 (owner, else highest-HP PC)" is **SUPERSEDED**: the breath **always** targets the enemy player
   character with the highest current HP who can be targeted (not a Nox Servant, not Hidden; tie = party order). The fragment
   still sets only the damage (150 + its current HP at release). No template write is needed any more (the
   `action_target_owners` option is no longer used by the kit; the engine ref stays, harmless). Handoff
   `tools/handoffs/wb-simplify-target.md`. **BUILD IN PROGRESS, not yet in the world.**
   **Now two moves:**
   - **Wailing Inhale** (new item). 200 MP. Targets the Soul Fragment with the **highest current HP** (any fragment, a Nox
     Servant's included). Marks, all expiring at the round end (`round_end` + `endsOnCutRound`, not cleansable): the fragment
     **"Soul Inhaled"**, the creature the breath will hit **"Breath Target"** (always the enemy player character with the
     highest current HP who can be targeted: not a Servant, not Hidden; the fragment's owner has no part in it, see the 2026-12-05
     ruling above), and himself **"Wailing Inhale"**. The mark order puts "Breath Target" first,
     so when nobody is legal no mark lands. Available only when some player character can be targeted
     (`ENEMY_PLAYER_CHARACTER_COUNT >= 1`).
   - **Wailing Breath** (the existing item, now the **release**). 0 MP. Forced as his next action. Deals
     **150 + the marked fragment's current HP at release** Poison to the creature carrying "Breath Target", still always
     hits, still **Massive** (join cards as before). The fragment destroyed before the release = 150 flat. Its chain clears the
     three marks. If he cannot release (the owner falls, he falls, he cannot cast, the round ends) the marks expire and
     **nothing fires**; the MP is gone (lead default, confirmable).
   - **The tell and the three answers** (player text of both items): the inhale is the tell; the party can **resist** Poison,
     **cut down the marked fragment's HP** on their turn (the damage is read when the release is computed), or **share** the
     breath by joining. Trimming must happen on the party's turns: a reaction after the card is dealt does not lower it.
   - **AI rows** (dragon `action_pattern_table`; the old WB row 4 becomes the release, the inhale is a new row):

     | Skill | Condition | Pri | Cd | Focus | Formula |
     |---|---|---|---|---|---|
     | Wailing Inhale (new row) | formula | 10 | 2 | `highest_current_hp` | `CUR_MP >= 300 && BOSS_CYCLE >= 1 && TURNS_REMAINING >= 2 && AE_COUNT_WAILING_INHALE == 0 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 1 && ENEMY_PLAYER_CHARACTER_COUNT >= 1` |
     | Wailing Breath (row 4, the release) | formula | 30 | 0 | auto | `AE_COUNT_WAILING_INHALE >= 1` |

     Priority 30 is more than 2 above Soul Confluence (23), so the priority window keeps only the release. The inhale keeps today's 10
     (used only when no opener / Strike / Devour qualifies; inhaling from 300+ leaves at least 100 MP, so Soul Devour cannot cut in).
     `TURNS_REMAINING >= 2` = he has another turn this round (the counter includes the current turn). Cooldown 2 on the inhale = at
     most every other round (the engine blocks a row while `round - lastUsedRound < cooldown`). The 2026-11-30 ruling still holds:
     Wailing Breath is **not** a turn-1 opener (the release can never be on activation 1).
   - **Timelines** (spec 4c): normal round D, P, D = inhale, the party answers, release. Army round: the inhaled fragment may act in
     between (nothing changes unless it is hurt). Party side exhausted (D, D): inhale then release at once; only resistance and
     joining apply. Marks still standing at a round end are swept.
   **Visual (the release; the inhale beat has its own shot, S6):** he opens his mouth as soul gathers there; at the peak a thin beam shoots almost instantly across the
   screen to the party, then swells into a massive beam nearly the screen's height for 3 s, then dies down leaving a
   trail of burn and soul flame. Camera: pan toward him during the charge, then quickly to the party on release.
   Revision (2026-11-20): the thin beam **holds longer as a feint/setup**, then the massive beam slams in as the
   payoff; the beam **ends in an explosion** bigger than the beam, with the camera **zooming out** to show it.
   Camera during the thin hold: a very slow drift toward the thin beam's end; when the massive beam hits, a move
   the opposite way to strengthen the impact.

7. **Zero Trigger: Nox Servant** (given 2026-11-20). He gains **1 Zero Power Clock section** when a player's HP is
   reduced to 0 and they are **not** saved by an effect that immediately revives them. That player is then revived
   with the status **Nox Servant**, and their Soul Fragment is **permanently** placed on the battlefield.
   **Nox Servant** (status): the creature can NOT be targeted by any action by an opponent and cannot take part in a
   Massive action. Ruled 2026-11-20:
   - ~~Revived at **full HP** (current Max HP, which Soul Tithe may still reduce).~~ *Superseded 2026-12-04 (ruling A
     below): a Servant is always at Max HP 1 / HP 1.*
   - The Servant **acts normally** (own turns, can attack him, help allies; allies can still target them).
   - Lasts the **rest of the battle** (through his falls and Crystal Rounds); the fragment stays too.
   - The permanent fragment follows every normal fragment rule: the owner stays **Soul-Torn**, it **still doubles**
     each round, it **counts for his AI rules** (CotM's "no fragment" gate, Soul Devour's pick). "Cannot be
     targeted" = by the party; **Soul Devour can still devour it**. When devoured, it **returns at the end of that
     round**: torn again from the Servant, taking **all their Max HP but 1**.
   - No fragment at the moment of the fall (none active, or devoured): **tear one now**, all Max HP but 1.
   - A Nox Servant **can't drop to 0 HP** (floored at 1); the trigger fires once per player.
   - Opponents can't harm them (can't target them); the HP floor of 1 still holds against EVERY other source.
   - Allies **can** target them with support actions (MP refill, heals, buffs).
   - A Nox Servant **cannot redirect** a harmful action onto themselves (Protect, cover, intercept or any similar skill): no route may make them a target of an opponent's action.
   - The **Zero Power** itself (what fires when the clock fills) is given later as its own move; gauge 6 = placeholder.
   - Ruled 2026-11-21: **player characters only** (Guests such as Kalina, summons and phantasms fall normally).
   - Not while he is **fallen** (Crystal Round): a player at 0 HP then is a normal KO. But when the **dragon form
     returns**, every player still at 0 HP becomes a Nox Servant at that moment (one clock section each).
   - The party **can't be wiped** while he stands (every fall turns into a Servant): intended; the Zero Power is the threat.
   - Ruled 2026-11-21: if **every** player is down during a Crystal Round (none a Servant yet), the battle is **not**
     lost: the wipe is held until the dragon returns, which converts them all to Servants (and so fires the Oath).
     The side-wipe check must wait for the Nox Servant step before ending the battle.
   - "Opponent" for the targeting block: blocked if the attacker is an opponent by the Servant's natural side **or**
     by a charmed/dominated side.
   - Also kept out of an **ally's** Massive action (no join card, not a target). Lead calls: a Protect-type option is
     hidden for a Servant (no charge spent on a refused redirect); an ally Massive action whose only target is a
     Servant is cancelled with a notice; a devoured fragment's re-tear waits while he is down (Soul Tithe's round end
     is paused then).
   - Confirmed 2026-11-21: a Servant whose fragment is torn now sits at **Max HP 1 / HP 1** (in Crisis) for the rest
     of the battle, back to that at each round end after a Soul Devour; ~~an existing fragment is kept as is (no extra
     tear)~~ *(superseded 2026-12-04, ruling A below: the existing fragment takes all but 1 too)*. Permanent fragments
     get no special look for now (badge hook soul-fragment-badge.js:104, deferred).
   - Ruled 2026-11-21: a Servant can never take **any** harmful action onto themselves (Protect / cover / redirect /
     splash), an ally's included.
   - Ruled 2026-12-04 (A), verbatim: "Player that becomes Nox Servant should always have 1 Hp, so their soul fragment
     will always have all but 1 max Hp as well." (asked: "The 'tear everything but 1 Max Hp' path should be
     prioritize when the player character has already becomes Nox Servant.") Every dragon phase. Whenever the
     Servant step looks at a Servant (the binding, each round end, each Army round start) the Servant ends at
     **Max HP 1 / HP 1** and **one** permanent fragment holds all the rest: none standing = tear a new one; an
     ordinary one standing = it becomes permanent and takes the rest (same token); a permanent one standing while the
     Servant's Max is above 1 (a refund, a heal of Max, an old save) = the rest goes into it. Replaces the 11-20
     "Revived at full HP" and the 11-21 "kept as is" above. **BUILD IN PROGRESS, not yet in the world.**
   - Ruled 2026-12-04 (B), verbatim: "Make it recover to full at round end." A Servant's permanent fragment goes back
     to full HP (current = its Max) at each round end, after the lock / Servant step. An overflow (HP above Max after
     Soul Confluence) is never trimmed; ordinary fragments are unchanged. Follows the round-end pause: no round end
     while he is down, so no recovery then. **BUILD IN PROGRESS, not yet in the world.**
   - 2026-12-05 (follows A): the **Servant step also runs at round end while he is down** (every Crystal Round, and
     every round after the Oath, when he never returns), and only it: no Calling, no ordinary lock, no recovery. A
     Servant whose fragment was destroyed or devoured is torn again (Max 1 / HP 1, a fresh full fragment) by the next
     round change in every phase. Engine hook `onRoundEndHeld` (tools/handoffs/army-p3-S.md, fix pass 6).
     **BUILD IN PROGRESS, not yet in the world.**
   - Ruled 2026-12-05 (user, relayed by the lead; spec `tools/handoffs/wb-inhale-spec.md` Change 1): **a Servant's permanent fragment is
     targetable by the party** (single-target, area and Kalina's area AI), like any ordinary fragment. Supersedes the
     "cannot be targeted = by the party" bullet above for the fragment (the Servant themself stays untargetable). Also what lets
     Wailing Inhale take it (item 6, "Option 2"). **BUILD IN PROGRESS, not yet in the world.**
   - Ruled 2026-12-05 (same pass): a permanent fragment **destroyed by the party gives its owner no refund** (no Max HP back); it
     **returns at full HP at the round end** (the Servant step respawns it from the owner's held Soul-Torn amount), and the **Servant
     stays at Max HP 1 / HP 1** throughout. **The same when Nidhogg's own moves remove it** (Soul Devour, Soul Strike kill, Soul
     Confluence donor): no refund on ANY path; Devour's MP gain is unchanged. *Lead default, confirmable* (the user ruled only the party
     case; spec Q1). **BUILD IN PROGRESS, not yet in the world.**

8. **Zero Trigger: Oath of Servitude** (given 2026-11-21). At 4 Zero Power (all 4 players fell and became Nox
   Servants), the battle enters the **Crystal Round until the end of the battle**. The Crystal gains half of the
   dragon's leftover HP. At the end of each round Nidhogg gains 1 Zero Power Clock; when it reaches 6 the Ascension is
   ARMED and he activates the Zero Power **Dragon King's Ascension** at the end of the NEXT round (3 Crystal Rounds in
   all: 4->5, 5->6 armed, the loss at the end of the third; see tools/handoffs/ascension-delay.md). Ruled 2026-11-21:
   - Fires the moment **every player character in the battle is a Nox Servant**, whatever the party size (4 players =
     exactly 4 Zero Power).
   - The **round-end +1** runs only AFTER Oath has fired (4 -> 5 -> 6: about two rounds to break the Crystal).
   - Crystal HP: **current AND max** both rise by floor(dragon's remaining HP / 2) (may exceed its old max).
   - The dragon form never returns. **Breaking the Crystal wins** the battle as usual.
   - Ruled 2026-11-21: the Crystal's **cracks never close** (the crack stage only goes up, even though HP/Max rise).
   - If converting the players still at 0 HP at a **dragon return** makes everyone a Servant: play the return,
     convert them, then the Oath fall straight after (that round is cut).
   - Lead calls: v1 reuses the ordinary fall show for the Oath; Nidhogg ends at HP 0 (so a Crystal break can win);
     Ascension is gated on the Oath state, not on Zero Power alone; Zero Power resets at conflict start.
9. **Zero Power: Dragon King's Ascension** (given 2026-11-21). "The heroes succumb to the power of the dragon king.
   Now their soul is bound to their servitude, for eternity." The players **lose the battle at the end of the round
   AFTER Zero Power reaches 6** (ruled 2026-12-12: 6 only arms it; dropping below 6 before then disarms it). After the
   loss the party is moved to the same place as after a victory (the Underground Area node in front of the Nether
   Bridge door) and the area closes the same way, with no victory / results screen (ruled 2026-12-12). The Ascension
   show (replacing the Zero Power cut-in) is designed separately.
10. **Soul Confluence** (given 2026-11-24; name confirmed by the user 2026-11-24, replacing "Soul Siphon", which
   two items already use). Skill. Uses his turn, no MP. Select the one Soul Fragment with the
   **highest HP** and transfer the HP of **all other** Soul Fragments into it; it **can go above its Max HP**.
   AI: only on his **1st turn of the round** (he has 4 activations), when the **total HP of all Soul Fragments is
   200 or more**, the **biggest fragment is under 300 HP** and the **others together hold at least 50 HP** (user ruling 2026-12-04; BUILD IN PROGRESS, not yet in the world). Spec: `tools/handoffs/nidhogg-soul-confluence-spec.md` (the spec said AI priority 19; **authored
   priority is 23**, cooldown 2). Animation: shipped 2026-11-28 (see "Animations" below).
   Ruled by the user 2026-11-24:
   - The donor fragments are **destroyed**; their owners get their **Max HP back but no current HP** (the same
     refund as Soul Devour, item 5).
   - The overflow above Max HP **counts for the round-end Calling**: a 300/100 fragment steals 300 from its owner
     (Max HP stops at 1, as always).
   Lead calls (the user can overrule): it needs **2 or more** fragments, otherwise it does nothing and the AI never
   picks it. A tie on the highest HP goes to the highest Max HP, then to party order. The permanent (Nox Servant)
   fragment follows every normal rule: it can be the recipient, and as a donor it is destroyed like a devoured one
   and returns at the end of the round (item 7). The Nox Priest's "Soul Siphon" trigger fires once per destroyed
   donor, as written. A destroyed donor triggers no on-kill passive (a fragment is not a creature).
   **2026-12-04 (user ruling: "Only Nidhogg own, non-offensive moves like Soul Devour and Soul Confluence."): while Army of the Damned is in effect, each donor is left standing at 1 Max HP / 1 HP** and gives the recipient only its HP above 1; a 1/1 fragment is not a donor, and with no real donor the move does nothing. A permanent (Nox Servant) donor keeps the rule above. Row option `remnant=armyOfTheDamned` on the merge row; **the AI gate changes for every phase (user ruling 2026-12-04: cap 300, at least 50 HP to give):** the biggest fragment must be under 300 HP and the others together must hold at least 50 HP (see the AI table, row 8). BUILD IN PROGRESS, not yet in the world (handoff `tools/handoffs/army-p3-R.md`).
11. **Soul Strike** (given 2026-11-27). Type: Skill. Accuracy: MIG + WLP + 7 (RULED, user, 2026-11-28; was +9). Target: one enemy creature.
   The user's words (2026-11-27): "Select the soul fragment with the highest HP and throw it at the target creature."
   **Current rule (RULED, user, 2026-11-28):** "Let's make the Soul Strike damage half the current HP of the soul
   fragment, then make the AI use it at more than 150 HP." Picked by the user: the fragment "loses half, survives".
   - Pick: the fragment with the highest current HP (tie -> highest Max HP, then party order, as Soul Confluence).
   - Damage X = **half the thrown fragment's current HP, rounded down**, Poison. No MP cost. Same defence as Call of
     the Master.
   - On a hit the target takes X and the thrown fragment loses the same X. The fragment **survives** with about half its
     HP. Its owner gets **no Max HP back** from the throw (nothing is destroyed).
   - The miss-for-half rule IS the existing keyword **Pierce** (user, 2026-11-27): on a miss **both numbers are halved
     again** (rounded up), so the target takes half of X and the fragment loses half of X.
   - The fragment's loss is the number **before the target's own reductions** (user, 2026-11-27: "Fragment loses the
     original damage, not damage after target reduction"). Resistance, reductions and reactions change only the
     target's damage. A hit on a target that takes 0 still costs the fragment X.
   - An overflowed fragment is thrown by its current HP like any other (half of that). The permanent (Nox Servant)
     fragment can be thrown and returns at round end like a devoured one. Any enemy creature (PC, guest, summon) can
     be the target.
   - AI: "prefer a big fragment" (user, 2026-11-27). Row: priority 20 (with Call of the Master / Army), cooldown 1,
     needs 1 or more fragment **and the top fragment's current HP above 150** (RULED 2026-11-28; was 100 or more), so X
     is at least 76.
   - Spec: `tools/handoffs/nidhogg-soul-strike-spec.md`; the 2026-11-28 change is in `soul-strike-half-step1.md` and
     `soul-strike-half-write.md` (`tools/handoffs/`).
   Before 2026-11-28: damage = the fragment's full current HP, dealt to both the target and the fragment (so a hit
   spent the fragment and refunded its owner's Max HP only), AI gate 100 or more, accuracy +9. Shipped in commit
   7f93ff055; superseded.
   **Known follow-up (not built):** the shipped Soul Strike animation still shows the fragment bursting on a hit. It
   needs a third ending: the hit lands and the fragment re-forms.
   **Rule for ALL his moves (user, 2026-11-27):** each move is used **at most once per round**, unless there is no
   other move, in which case he uses Claw or Tail Stab.
   **AI as built (2026-11-27):** every move is at most once per round, except the Claw / Tail Stab fallback. Soulflare is
   priority 4, once per round, plus a last-resort Soulflare row (priority -2, no cooldown) that is eligible only when
   neither Claw nor Tail Stab can act.
   Known and accepted: out of MP with no usable row, the GM picks.

   **Status stances (user, 2026-11-27):** "We will make Nidhogg immune to Frightened, and resistance to most status
   effect. Also immune to instant death and any debuff that prevent him from taking turn." As written: **immune** to
   Frightened, Doom, Sleep, Stunned; **resistant** (the status lands at 1 charge) to every other status that has a
   stance, including Paralyzed, Silence, Berserk and Suppress (lead call, the user can overrule). Open: no stance
   exists for Snared, Provoked, Armor Break, Magic Break, Stop-style turn removal, or kill effects that are plain
   damage. Open: the Sealing Crystal lacks the Sleep and Stunned stance (meant to be immune to everything); the fix
   waits for the user's OK. **Update 2026-11-28:** the Sealing Crystal is now **immune to all 39 statuses**
   (commit 2b7b883f9), so Sleep and Stunned are covered.

   **Status stances, as ruled 2026-11-28 (supersedes the list above where they differ):** the dragon is **immune** to
   Doom, Frightened, Sleep, Stunned, **Paralyzed** and **Silence**. (Paralyzed and Silence were added 11-28: in a test
   fight Paralyzed blocked Skill-type actions and switched off Call of the Master, Soul Devour, Army of the Damned,
   Soul Confluence and Soul Strike.) The six basic stat debuffs **Slow, Dazed, Weak, Shaken, Enraged, Poisoned have no
   stance and land normally** (user, 2026-11-28: "Remove the immune/resistance on basic debuff"). He stays **resistant**
   to the remaining statuses (Envenomed included). The Sealing Crystal stays immune to every status. Source:
   `nidhogg-balance-write-2026-11-28.md`, `nidhogg-tune-write-2026-11-28.md`.
   **Design rule, not an open issue (user, 2026-11-28: "Don't change how debuff work currently. It's part of the
   game."):** a debuff loses one charge at the end of each turn its bearer takes. On a boss with 4 turns per round, a
   debuff therefore lasts about one round. This is intended.

   **Animations (2026-11-27):** Soul Confluence and Soul Strike have candidate clips on the review board, awaiting the
   user's verdict. Both keep the engine action at `show=none` and play from the item's animation script, with the
   engine writes on the surge / impact gate. **Update 2026-11-28:** the live items now carry the scripts (shipped in
   commits 84fc1588a and 2b7b883f9).

12. **Soulflare** — AUTHORED (recorded 2026-11-28 from the world data). Spell. Accuracy INS + WLP + 5 (RULED, user,
   2026-11-28; was +7), vs **M.DEF**,
   Range. Up to 3 targets. Damage HR + 40 Poison (RULED, user, 2026-11-28; was HR + 60). Costs **50 MP per target** (150 for three). Adds Burn to each target
   hit. AI: priority 4, **cooldown 1 again (RULED, user, 2026-12-05 evening, after balance run 16 showed the cooldown-2 fight too gentle; was 2 for one day)**, plus a last-resort row (priority -2, no cooldown) used only when
   Claw and Tail Stab cannot act. Authoring record: `tools/handoffs/nidhogg-soulflare-author.md` (authored 2026-11-21;
   lead pre-test gate rulings 2026-11-22). No dated user ruling for this move is recorded in that file.
13. **Requiem of Soul** — AUTHORED (recorded 2026-11-28 from the world data). Spell. No accuracy roll; each enemy makes
   a MIG + WLP save at DL 16 (interactive). Costs **100 MP**. All Enemies, Overflow. A failed save applies Poisoned and
   Envenomed; no damage. AI: priority 5, cooldown 1, only when 2 or more legal targets lack Poisoned or Envenomed.
   Authoring record: `tools/handoffs/nidhogg-requiem-author.md` (dated 2026-11-22; lead rulings 2026-11-22). No dated
   user ruling for this move is recorded in that file.
14. **Army of the Damned** — REDESIGNED 2026-12-04, **BUILD IN PROGRESS, not yet in the world** (spec
   `tools/handoffs/army-phase3-spec.md`; author script `tools/fvtt-playwright/scripts/_author-nidhogg-army-phase.mjs`,
   written, not run). It is no longer a move he casts: the item becomes a **Passive** that describes the rule and carries
   the show. Rulings (user, 2026-12-04): unlocks go by **Crystal count, not Crystal HP**: Wailing Breath from the 2nd
   dragon phase, Army of the Damned from the 3rd. The Army is **in effect from the start of the 3rd phase until his
   fall**. At each round start, every player without a standing Soul Fragment gets one created at **1 Max HP**, just
   before **every fragment gains 1 activation**. After each dragon turn, **one fragment acts at once, lowest HP first**.
   The Army animation plays **once**, when it activates at the start of the phase. Replaces the 2026-11-28 version (a
   self skill giving every fragment 1 extra turn this round, cast on his first turn with 3 or more fragments; AI priority
   20, cooldown 2). Old authoring record: `tools/handoffs/SESSION-2026-11-20-nidhogg.md`.
   **2026-12-04 (user ruling: "Only Nidhogg own, non-offensive moves like Soul Devour and Soul Confluence."): while the Army is in effect, his own Soul Devour and Soul Confluence leave the fragment at 1 Max HP / 1 HP instead of destroying it** (it keeps its turn). Soul Strike, the party's kills and his fall still destroy. BUILD IN PROGRESS, not yet in the world (handoff `tools/handoffs/army-p3-R.md`).

15. **Terrifier** (given 2026-12-05; **BUILD IN PROGRESS, not yet in the world**: spec `tools/handoffs/nidhogg-buff-spec.md`; author script
   `tools/fvtt-playwright/scripts/_author-nidhogg-terrifier.mjs`, written, not run). A buff move. Flat **75 MP**; it affects Nidhogg himself and
   every Soul Fragment standing on his side when he casts it. Until the end of the round, every action of a buffed creature that
   **hits** a target also applies **one of Slow / Dazed / Weak / Shaken** to that target, chosen at random per hit among the ones the
   target does not already have. A buffed **fragment** also gets **+3 accuracy** (Nidhogg gets none; nobody gets extra damage). The user's words
   (2026-12-05):
   - "We can have a buff move…"
   - "An upgrade to his normal attack is great, but I want it to affect the fragments moves as well."
   - "Instead of poison, can it apply 1 of the 4 basic debuff that decrease 1 of the stats?"
   - "I would have it random on hit. During phase 3 with the dragon + fragment, different debuffs can spread quickly."
   - "I would have it increases accuracy + 3 as well, just for the fragments."
   - "The move name can be Terrifier. With a roar included in the animation. The buff effect itself should be on a darker, more serious side animation."
   - "Instead of 50 Mp per target. 75 Mp that affect self + ally should be better."
   **RULED (user, 2026-12-05, after the push):** the random debuff keeps drawing among statuses the target is *immune* to (a wasted
   draw on Hina / Blanche is fine: "It's ok"). No change. **Magic Mirror may reflect Wailing Breath** ("It's a one-time usage and a good
   moment for the player"): keep the engine behaviour, do not block it.
   Lead defaults awaiting confirmation: lasts until the end of the round (a cut round ends it too); moves that roll no check (Requiem of
   Soul, Wailing Breath) do not trigger it; a target immune to the drawn status just shows the immune cue; both effect templates are tagged
   buff + dispellable, so they show on the status strip and the party can dispel them (Dispel / Disenchant remove them); Soulflare is not changed. Look: a roar by Nidhogg, then a dark,
   rigid, desaturated buff look (not the bright soul-green); animation is a later step.

   **AI table as authored (2026-11-29)** (dragon `action_pattern_table`, target focus auto unless noted):

   | # | Skill | Condition | Pri | Cd | Formula |
   |---|---|---|---|---|---|
   | 0 | Call of the Master | formula | 20 | 0 | `ACTIVATION_NO == 1 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT == 0` |
   | 1 | Claw | always | 1 | 0 | |
   | 2 | Tail Stab | always | 1 | 0 | |
   | 3 | Soul Devour | formula | 15 | 1 | `CUR_MP < 100 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT > 0 && AE_COUNT_SOUL_DEVOUR == 0` (focus highest_max_hp) |
   | 4 | Wailing Breath (the release) | formula | 30 | 0 | `AE_COUNT_WAILING_INHALE >= 1` (2026-12-05, BUILD IN PROGRESS, not yet in the world; was pri 10 / cd 1 `CUR_MP >= 300 && BOSS_CYCLE >= 1`, and `BOSS_STAGE >= 2` before 2026-12-04) |
   | 5 | Soulflare | always | 4 | 1 | cooldown 1 again (RULED, user, 2026-12-05 evening, after balance run 16 showed the cooldown-2 fight too gentle; was 2 for one day) |
   | 6 | Requiem of Soul | formula | 5 | 1 | `ENEMY_COUNT_LACKING_POISONED__ENVENOMED >= 2` |
   | 7 | ~~Army of the Damned~~ | | | | REMOVED 2026-12-04 (build in progress): the Army is now a phase rule, not an AI move |
   | 8 | Soul Confluence | formula | 23 | 2 | `ACTIVATION_NO == 1 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 2 && CONFLICT_OBJECT_HP_SOUL_FRAGMENT >= 200 && CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT < 300 && CONFLICT_OBJECT_HP_SOUL_FRAGMENT - CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT >= 50` (RULED 2026-12-04, one rule for every phase: cap 300, at least 50 HP to give; BUILD IN PROGRESS, not yet in the world) |
   | 9 | Soul Strike | formula | 20 | 1 | `CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 1 && CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT > 150` |
   | 10 | Soulflare | always | -2 | 0 | last resort (only when Claw and Tail Stab cannot act) |
   | 11 | Wailing Inhale (new, 2026-12-05) | formula | 10 | 2 | `CUR_MP >= 300 && BOSS_CYCLE >= 1 && TURNS_REMAINING >= 2 && AE_COUNT_WAILING_INHALE == 0 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 1 && ENEMY_PLAYER_CHARACTER_COUNT >= 1` (focus `highest_current_hp`; BUILD IN PROGRESS, not yet in the world; row key assigned by the script, 11 on today's export) |
   | 12 | Terrifier (new, 2026-12-05, **BUILD IN PROGRESS, not yet in the world**) | formula | 22 | 2 | `ACTIVATION_NO == 1 && CUR_MP >= 75 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 1` (row index = next free at write time: 12 once the inhale row exists, else 11) |

   **Design intent for the round (user, 2026-11-28, verbatim):** "The idea is to let the special move on the first turn
   to set the tone of the round. The 3 other turns are the compliment moves."
   Measured state (balance run 2, 33 rounds): turn-1 openers today are Call of the Master, Army of the Damned and
   Soul Confluence. 24 rounds opened with one of them, 7 with Soul Strike (mostly the round after a Confluence), 2 with
   Soulflare / Soul Devour. **RULED (user, 2026-11-30): Wailing Breath does NOT become a turn-1 opener;**
   its row and gate stay as they are (it fired 13 times in the five fights of balance run 10 unaided).
   **RULED (user, 2026-11-30): Soul Master's Poison-resistance strip stays as written** ("No. Keep as is."): after a
   hit, later attacks only, until the end of the round.
   **RULED (user, 2026-11-30): Soul Strike has two endings only, burst (fragment destroyed) and survive (fragment
   alive, hit or miss);** the re-form ending is dropped.

   Claw and Tail Stab are his **fallback moves**: used when no other move can be used (by the AI's rules or for lack
   of resources). Moves without a specific visual from the user get a simple animation; all of them get SFX.

   Animations APPROVED 2026-11-19 (reviewed as videos with sound): Call of the Master v2 (wave launched from his
   mouth on the roar, ~2.3× faster, hit stun; claude.ai/artifact/QM5uhaYeHgBi8xsDEoJxbR), Claw + Tail Stab
   (claude.ai/artifact/DNtHcknLb45VxUEdeJrPJV; recoloured to green glow + a slight flame leftover). Sources:
   `tools/anim-studio/lib/nidhogg-shots/`, builder `lib/nidhogg-signatures.js`; recorder `tools/anim-studio/bin/record-motion.mjs`.

Earlier ideas (superseded by the ruling above, kept for the record):

- **Devour.** Nidhogg eats a Soul Fragment to heal or power up. Makes fragments a
  target for both sides.
- **Gnaw the seal.** A charged move that heals the Crystal if not interrupted. Clashes
  with "Crystal damage never heals"; pick one.
- New moves per crack stage (§3).
- Adds? If he summons adds, they need a rule for his fall: vanish with him (like the
  fragments) or stay.
- Zero Power?

---

## 5. Numbers — PROPOSED skeleton

Soul Tithe punishes length: an ignored fragment doubles every round. So fight length is
the main balance lever, more than any single number.

- **Target: 3 cycles, about 9–10 rounds in total** (3 × (2–3 dragon rounds + 1 Crystal
  Round)). RULED 2026-11-10: that is the goal.
- **Crystal HP ≈ 2.5 × the party's focused one-round damage** at this level, so the
  third Crystal Round is the break, and a great round can finish it in two.
  (Early estimate, superseded 2026-11-29: the Crystal is 1500 HP and measured Crystal
  Rounds average about 390-410 damage, so it takes about four. See the balance runs below.)
- Measure with the sim (`conflictEvent: "soul-tithe"`) and Mindscape once the kit exists.

### Balance runs (2026-11-28/29)

Five seeded full-fight sim runs (5 fights each) set the HP cut and the move tuning. Detail:
`tools/handoffs/nidhogg-balance-sim-run5-2026-11-28.md`.

| Run | What changed | Fights where he fell to damage | Fight length (rounds) | Party HP lost per round | Party damage to him per round |
|---|---|---|---|---|---|
| 1 | Dragon 1500 HP, Crystal 2500 HP | 0 of 5 | 6-9 | 206 | 76 |
| 2 | 600 / 900 HP + sim party fixes | 1 of 5 | 8-11 | 227 | 82 |
| 3 | Run 2 + party Poison-resistant (test only) | 4 of 5 | 8-14 | 214 | 79 |
| 4 | Soul Strike half + gate 150, accuracy -2, Call of the Master +10, six debuffs opened | 1 of 5 | 6-11 | 224 | 85 |
| 5 | Soulflare HR + 40 | 5 of 5 | 11-15 | 192 | 82 |

All five runs ended in a party loss. The party side is the sim's automated brain (about 80 damage per round), so
real-table damage is unknown. That is the open question for the playtest.

After these runs the HP was raised to 700 (dragon) / 2000 (Crystal) on 2026-11-29; the runs above were at 600 / 900. The Crystal was then lowered to 1500 (RULED user 2026-11-29; was 2000 earlier the same day: measured Crystal Rounds average about 410 damage, about 720 with nobody down and the minion alive, and no Zero Power bursts: tools/handoffs/nidhogg-balance-sim-run8-2026-11-29.md).

**(Superseded: dragon HP is now 600, RULED user 2026-12-06, to shorten the fight; Crystal stays at the value in its own row.) HP was closed at 700 / 1500 (RULED, user, 2026-11-29, after run 9).** Run 9 gave the automated party its first wins (2 of 5, rounds 12 and 15, both through the Oath's back-to-back Crystal Rounds; 3 defeats by Ascension with the Crystal at 422 / 273 / 104): tools/handoffs/nidhogg-balance-sim-run9-2026-11-29.md. User: "I think player should do better as time goes on and they learn the moveset. The player winning during Oath is perfect, tho I doubt it will happen in actual play." Do not lower HP to make the automated party win; re-open only if the playtest says so.

---

## 6. How it fits the engine — PROPOSED

### 6a. Not a second conflict event

Soul Tithe already holds this fight's conflict-event slot, and events do not stack
([conflict-event-design.md](conflict-event-design.md), "The shape"). The cycle is
therefore a **boss rule** pinned to Nidhogg, like Geist's undying rule
(`battle-end/undying/geist-blackest-night.js`), and not an event. The Geist route itself
(fake victory → BATTLE_ENDING → resume) is too heavy for a fall that happens every few
rounds and should never look like an ending, so the rule rides BD's builtin-reactor seam
plus a round-end beat instead.

### 6b. The Crystal is the battle-ender

The win rule is "the enemy side is wiped when the Crystal is destroyed":

- The Crystal **counts** for `countsForSideWipe` (it is NOT a plain `bdObject`, which is
  excluded from the tally). A fallen Nidhogg plus fragments must never read as a wiped
  side, or his first fall would end the fight as a victory — Soul Tithe's own rule ("all
  real enemies die, fragments remain → victory") has the same trap.
- Like a battlefield object it pays no EXP of its own, takes no turns, and the AI never
  targets it.

### 6c. A general "out of play" primitive

Both the hidden Crystal and the fallen Nidhogg need the same thing: a combatant that stays
in the conflict but is **out of play** — token hidden, untargetable by players and AI, no
HP bar, no turns, no tracker icon, ignored by "all enemies" targeting, and (for the
Crystal) still counted as alive. Nothing in BD does this today (Lightning Crystal and
Soul Fragments are spawned and removed instead). Proposed: one general marker read at the
same sites `battlefield-object.js` lists, so later bosses can reuse it.

### 6d. State

Phase (`dragon` / `crystal-pending` / `crystal`) and the cycle count live on an AE on the
Crystal, per conflict-event rule 2: it survives F5, rewinds with the actor, and replicates.

### 6e. Wiring

Nidhogg's battle payload carries `context.conflictEventId: "soul-tithe"` (proposed
2026-11-08, still unconfirmed). Soul Tithe also needs two new hooks for this fight:
destroy every fragment on Nidhogg's fall (§2b), and stay suspended while he is down (§2c).
The Great Seal's random battles keep the scene's
Lightning Crystal setting. *(Superseded 2026-11-12, see 6f: Soul Tithe goes on the scene.)*

### 6f. Engine rulings — RULED (2026-11-12)

The engine plan's (`tools/nidhogg-fall-mockup/ENGINE-PLAN.md`) eight open questions, answered by the user:

| # | Question | Ruling |
|---|---|---|
| 1 | The cut round: do "until end of round" effects expire? | **No, they carry over** into the Crystal Round (the cut skips the round-end AE sweep too; they run out at the Crystal Round's end). |
| 2 | Dragon MP on his return | **Full MP** (and full HP). |
| 3 | Crystal EXP / Zenit | **None.** A general `noRewards` actor flag, read by the battle-end rewards. |
| 4 | Where the Crystal stands | **Where the dragon stood** (his token's position). |
| 5 | When the fall show starts | **At the killer's turn end**, after the action and its reaction windows (ruling 2c.1). |
| 6 | The Champion red fall + KO pose | **Both skipped.** On-defeat skills still fire. |
| 7 | The return | **Instant swap for v1** at the round boundary; a reverse show is designed later. |
| 8 | Where Soul Tithe is set | **On the arena scene** (Valley_Battlemap003's conflict event), not on the Start Battle row. Every battle on that scene then runs Soul Tithe. |

---

## 7. The Crystal in 3D — method RULED (2026-11-10): our pixel renderer, trial first

### 7a. How to draw it

| Approach | What | Read |
|---|---|---|
| **Our pixel 3D renderer** ⭐ | The `pixel-vfx-materials` ice shape library (`lab/ice-shapes.js` `drawSolid`): a real convex faceted mesh posed in 3D, lit by one light, painted to the ice material rules (dark rim, facet ramp, edge lines, glint). The `prism` and `cluster` meshes are crystals already. | A true 3D solid that turns and catches light, in the same pixel style as every other effect. House-style tier 1. |
| three.js mesh | The vendored three r128 renders a smooth crystal offscreen into a PIXI texture. | Real refraction/shader looks, but smooth shading clashes with pixel FX around it. |

**Ruled: try our pixel renderer first.** The look (the user, 2026-11-10): **a red crystal
with a green flame inside** (Nidhogg's soul, in the Soul Tithe soul-fire colours);
**rotates horizontally** (about its vertical axis); **pointed top and bottom, a diamond
(the suit) overall, but asymmetric.**

Either way the Crystal is drawn as its **own token
art** (a live texture), not as part of the stage camera: players can set Battle depth to
Off, and this scene has no 3D camera preset yet. It then works in 2D and under the 3D
camera alike.

### 7b. States to animate

| State | Look (draft) |
|---|---|
| Hidden | Nothing, or a faint pulse in the floor seal. |
| Rising | Nidhogg's dissolving body streams into the seal; the Crystal rises out of it. |
| Idle | Slow roll (1/6 turn per loop, so it loops seamlessly), hover, inner green pulse. |
| Hit | Struck facet flashes white, chips fly. |
| Cracked (75 / 50 / 25 %) | Cracks painted across facets, more glow leaking through each stage. Doubles as Nidhogg's phase indicator (§3). |
| Sinking | The Crystal drops back into the seal as Nidhogg reforms from it. |
| Shatter | The ice shatter rules: break along facets, shards and glints, the seal on the floor goes dark. |

Palette sampled from the arena's greens. Performance follows the Soul Tithe rules the user
approved: bake the idle loop, live sim only during flares, FX at 30 fps.

**Mockup first**, in an artifact, before anything is built in game.

---

## 8. Mockups

- **Mockup 1 (2026-11-10):** the crystal at rest on The Great Seal. Sources in the
  scratchpad of session fc3159d9, `nidhogg-crystal/` (`fx/crystal.js` renderer,
  `index.html` page, `work/still.mjs` Node stills), built on the vendored pixelfx
  (`burn()` for the soul fire). Controls: damage stage, strike, glass amount, how much
  soul shows through, turn speed, 8 shapes, pixel size, FX rate. About 2 ms a frame live
  (headless, this PC); in game the idle turn would be baked (§7b).

- **Mockups 2–4 (2026-11-10, same artifact):** larger crystal (towers ~3× a PC at pixel
  size 2), soul centred, merged soul fire (`fx/soul-ball-fire.js`, a port of the approved
  `ballFireAura`), more cracks and debris, red aura, rays of light, and a **Battle camera**
  view: the rest framing of a 1920 × 1080 screen on this map with the party on its line.
- **The user's chosen look (2026-11-10), now the mockup's defaults:** glass 95 %, soul
  shows through 40 %, soul fire rage 180 %, rays Strong, ray colour red, one turn 12 s,
  shape 6 (seed 68), pixel size 2, effects at 60 fps.

- **Mockups 5–7 (2026-11-10):** rays come FROM THE CRACKS as soul-green beams in 3D
  (one wide beam per crack starting point plus two thin ones along its cracks; they turn
  with the crystal, foreshorten toward the camera, hide behind it on the far side, stop at
  the floor; none while intact). They burst out in ~0.1 s with a white-hot flash and then
  hold RIGID (the user found the idle sway "too cartoony"). Cracks start from 4 / 5 / 6
  points spread round the crystal per stage, so every stage is always visible.
- **RULED (2026-11-10): the crystal phase is played in deep darkness.** The arena goes
  **pitch black**: the ground is not visible at all (the user, 2026-11-10: "I can still
  see the ground a bit" at 94 %). Only the crystal's own light remains; the units are not
  darkened, and the beams are not stopped by a floor that cannot be seen. Expected in game: fade to
  dark as Nidhogg falls, back to the lit arena as he returns.

- **The crystal's death — RULED script (2026-11-10), mockups 8–9.** ~26 s: the spin slows
  to a stop (0–2 s); four flashes, sudden white easing back (2, 4, 5, 7 s); 3 s of silence;
  a screen flash as cracks spread through the whole crystal (10 s); the soul pours out of
  three cracks well apart, one at a time (10.8, 12, 13.2 s), each shoving the crystal the
  other way with 0.5 s of shake, and **pouring at full force until the end**; the screen
  whites out from the crystal (from 14.4 s); the crystal **shatters early in the white-out**
  (15 s) so the player sees it, its facets flying off as shards while the soul bursts into
  green flame that floats up; full white (17.8 s), then the white clears onto the arena, lit
  again. **No traditional victory screen** ("probably"; what follows the white is still to
  design).

- **Mockups 10–11 (2026-11-10, v13–v33): the death, as it now stands (the build target).**
  Timeline (`crystal-death.js` `DEATH`): the spin stops (0–2 s); flashes at 2 / 4 / 5 / 7 s;
  cracks through the whole crystal + a screen flash (10 s); the soul pours from three cracks
  facing the camera, one at a time (10.8 / 12 / 13.2 s, 3D streams); the **build-up** (13.5–17 s):
  harder and harder shaking, four more pours (14.1 / 15 / 15.7 / 16.3 s), the inside whitens;
  the white-out starts (16.4 s); **shatter at 17.0 s** — the facets break into tumbling 3D glass
  slabs + chips + glitter, and the **11p explosion**: a dip to dark, a 0.07 s hit-stop, a white
  hero frame, the arena lit soul green, a starburst, two 3D shock rings, spark streaks, the soul
  bursting from the whole crystal shape; full white (19.8 s), held to 20.4 s, clears onto the lit
  arena by 22.4 s; end 28 s. An anime impact frame was tried and removed ("maybe next time").
- **The death's camera (mockups 11f–11o):** from 10.8 s the game's 3D camera orbits round the
  crystal and down to a low spot close to it (eye 0.6 m), square to the party line through the
  Blanche / Keren middle (done by 13.5 s); the GM desk and player HUD slide away and the party
  tokens are hidden while it stands there; from 15 s an accelerating pull-away to 28 m, its stop
  hidden by the full white, and back to the battle framing under the white. Built as a **placed
  shot** in the game camera (`battle-stage-3d-rules.js` `placedRig` / `orbitPath`,
  `camera.stand(...)`), uncommitted.

## 8b. The dragon's fall → the crystal — RULED (2026-11-11), mockup FINAL (the build target)

Mockup: https://claude.ai/artifact/Kao8wZHgeyWuin23TZZ4Lp (v15, "Current pick"). Sources (local, gitignored):
`tools/nidhogg-fall-mockup/` (`index.html` is BUILT by `bash work/build.sh` from `work/style.css` + `work/body.html` +
`work/script.js`; effects in `fx/`). Engine plan (seam, phases, out-of-play AE, open questions):
`tools/nidhogg-fall-mockup/ENGINE-PLAN.md`.

**Look rulings.** The dragon's BODY turns into black smoke (front "From his core": charge → white flash → a ragged
edge chars him black and each charred pixel lets go as smoke, lit green from below) and the smoke swallows the arena.
The soul is ALWAYS inside its crystal (never shown alone, the crystal never forms round it late). The light pulses in
BOTH colours (red halo painted as stepped bands round a green core — added red + green turns yellow). No camera moves
except the ones below. The smoke's engulf texture must not repeat (one frame-sized field, 2 octaves, the second
rotated); the arena is drawn exactly as long as the smoke (it once blinked back for 0.1 s). The drawn-in swirl
(mockup 4) and the slow multi-line light pass were REJECTED.

**First fall (20.6 s)** — `COMBO.first` in `fx/void-birth.js`, `SHOW.first` in `work/script.js`:
| t (s) | beat |
|---|---|
| 0.1–1.0 | his soul's light gathers (rim crackle, streaks into the core, shudder); the HUD fades out 0.15–0.6 |
| 1.0 | white flash + floor ring |
| 1.07–3.7 | body → smoke; engulf 3.0–7.0 — **covers the party and summons too** (first fall only) |
| 6.7–7.4 | the smoke's last light sinks to black; **black at 7.4** |
| 7.5–8.2 | camera moves (unseen) so the crystal is centred on screen |
| 10.4 / 11.9 / 12.8 | three blips (red + green point of light, rings; 2 s of nothing before the first, a longer gap after it) |
| 13.2–14.6 | the crystal fades in **SOLID** (opaque: no soul, no inner light), then holds solid |
| 17.2 (0.45 s) | ONE quick thick flash crosses it in 3D (bends at every facet edge; facets facing the light brighter, edges flare white); behind it the glass is clear |
| 17.65 | his soul in plain sight, soft swell, no screen flash |
| 18.2–19.4 | camera back to the battle framing; the party fades back in 18.5–19.4 |
| 19.4–19.9 | the HUD returns; the battle continues (Crystal Round) |

**Later fall (5.8 s)** — mockup 3's blip with the debris removed: charge 0.08–0.38, flash 0.38, smoke by 1.5, black
3.25, pulses 3.35 / 3.8, red motes gather 3.5–4.25, a breath in, **the crystal pops in at 4.3** (white frame, shake,
shock rings, glitter, screen flash, the cracks it has, NO glass shards: `crystal.js st.debris = false`). The party stays
visible; no camera moves; the HUD stays.

**Crystal renderer additions** (port into `scripts/sealing-crystal/crystal-render.js`; the mockup's `fx/crystal.js`
was v3 + these): `st.reveal` 0..1 (facets lit one by one), `st.opaque` 0..1 (front glass alpha → 1, inner light leak,
back edges, crack beams off), `st.sweep { pos, k, before, after, lines:[{o,w,k}] }` (the plane of light in 3D: faces carry
`n` + `a` for per-pixel depth), `st.debris` (false = hit shake + white frame without shards). Defaults draw as before.

**HUD hiding = a reusable primitive** (the user: "might be used many times in the future"): ref-counted
`hide(reason) → token` / `show(token)`, every client, fades, safety release at battle end / scene change. Nothing like it
exists yet (the death show fades the desk/HUD itself — fold that into the primitive).

**Sound — RULED (the user's picks, 2026-11-11).** Game convention (`scripts/shared/sfx-cues.js`): a one-shot starts at
max(0, beat − peak). Files are Forge `Sound/` (`Soundboard_X.ogg` in the mockup = `Soundboard/X.ogg`). Volumes as listed.
| moment | first fall | later fall | file (peak s) | vol |
|---|---|---|---|---|
| soul's light gathers | beat 1.0 | beat 0.38 | Soundboard/Magic3.ogg (0.05) | 0.5 |
| white flash | 1.0 | 0.38 | Flash.mp3 (0.5) | 0.55 |
| body → smoke | — | — | (none) | |
| the smoke swallows all (BED: fade in 0.8 s, loop, fade out over the last 1.2 s) | 2.8–7.4 | 1.0–3.25 | BGS/Darkness.ogg | 0.5 |
| each blip | 10.4, 11.9, 12.8 | — (none) | Soundboard/Blind.ogg (0.15) | 0.5 |
| red motes gather | — | 3.95 | Soundboard/Magic2.ogg (0.6) | 0.45 |
| the crystal pops in | — | 4.3 | Soundboard/Ice2.ogg (0) | 0.5 |
| crystal fades in solid | (none) | — | | |
| the flash passes through | 17.35 | — | Soundboard/Wind1.ogg (0.4) | 0.55 |
| his soul shows | 17.7 | — | Soundboard/Fire1.ogg (0.35) | 0.5 |
| HUD returns | (none) | — | | |
The picks also live in the artifact db (`picks/current`, ArtifactData get). Mockup engine: `fx/sfx-track.js`.

## 8c. Nidhogg's return (Crystal Round → him) — mockup v21 RULED (2026-11-15), BUILT (2026-11-16, uncommitted)

Mockup: `tools/nidhogg-return-mockup/` (v21, local, gitignored; rulings in its `HANDOFF.md`). Port plan and the
per-package record (WP1–WP7, every number measured): `tools/nidhogg-return-mockup/PORT-PLAN.md`.

**What it does on screen.** It plays at the ROUND_START after the last Crystal Round (`boss-cycle.js` `returnBoss`), on
every client, the HUD hidden throughout. *Phase 1:* the dark closes in on the crystal from the tips of its beams, then the
glass, then the core, which stays at full light; the front never stops, it only slows, slowest just before the core is
gone. Then one star of light where the core was (arms up/down, longer left/right) that dims, cools to a dark green pixel
and wavers as it goes out, to pure black (no floor glow, no trace). *Phase 2:* a pause of black while the camera pushes in
on where his face will be; his eyes, mouth and claws come up out of the dark together (glow + two halos), a wind-up
(brighter, a rumble shake), then he ROARS: rings of light from his mouth, a hard camera pull-back past the battle
framing, and the roar blows the black off the arena as 3D smoke (thrown out from his mouth on screen; his face clear
first). *His look:* the screen darkens toward its edges (the party stays lit), his eye and mouth burn up and throb twice,
and his eye bursts into flame. Then he is handed back to his own token with no pop, and the battle goes on.

**Timeline** (default plan: `len` 3.6, `pause` 2; `nidhogg-return.js` `returnPlan`, s from the start):
| t (s) | beat |
|---|---|
| 0–0.3 | HUD fades out |
| 0–3.6 | the dark closes in (glass by 0.93, only the core by 2.10); the star is born in the last 0.45 s of the core |
| 3.6 | **`hidden`**: the core is gone (rules: the crystal goes out of play); the star at full strength, then only weakens |
| 6.2 | black; the camera starts its push-in (2.0x on his head at 0.42 W by 8.6, creeping to 2.12x) |
| 8.2 | his glowing parts come up together (2.2 s), breathe, wind-up from 10.8 (rumble 1.6 px) |
| 11.35 | **`reveal`** = the roar (rules: full HP / MP, in play, the cycle's next phase): rings (7, every 0.13 s), shake 7 px, the smoke; the camera pulls back to 0.92x in 0.5 s, on the battle framing by 12.85 |
| 12.95 / 13.17 | his look (up 0.4, hold 1.0, down 0.8) / the eye's burst (220 flames) |
| 14.12 | the last of the smoke is gone (`clear` = roar + the smoke's doneAt) |
| 15.25–15.75 | HUD back; **`end`**: the show hands him back, the battle goes on |

**Files** (`scripts/sealing-crystal/` unless noted). Pure (Node-tested): `nidhogg-return.js` (the clock: plan, state per
second, beats, `lateStartAt`), `return-close.js` (phase 1 close-in + the star), `return-smoke.js` (the 3D smoke field +
`returnVeil`), `return-painter.js` (the smoke painter, layers back/front/veil), `return-stage.js` (the mockup frame laid
on the battle framing and on his drawn sprite, glow parts, rings), `return-look.js` (camera view, his look, eye burst,
the floor fit to the 3D camera). Shared: `smoke-cloud.js` (v17 cloudFast; the fall renders identically),
`crystal-painter.js` / `crystal-runtime.js` (the close-in pass on the crystal), `crystal-worker.js` /
`crystal-host-lib.js` (painter `"return"`, Worker lanes), `arena-void.js` (`holdArenaLit`), `shared/hud-curtain.js`.
Show: `nidhogg-return-show.js` (every client: the show container above the backdrop and under every battler, Worker
smoke + GPU veil, glow / rings / look, camera claim, late join, the GM's `presentNidhoggReturn` broadcast; registered as
Boss Cycle transition `"nidhogg-return"`). Rules: `battle-director/boss-rules/boss-cycle.js` `returnBoss` (no show =
the old instant swap; F5 before the reveal replays from the start, after it nothing replays). Data: Nidhogg's
`bossCycle.transition.return = "nidhogg-return"` (`_author-nidhogg-crystal.mjs`). Tests: `nidhogg-return`,
`return-close`, `return-smoke`, `return-stage`, `return-look` `.test.mjs`, `boss-cycle.test.mjs`.

**Multiplayer.** Each client plays its own show on the GM's beats. The GM's broadcast carries an id and the GM's start
(server time); a client that gets it late starts at that second. A client whose canvas becomes ready mid-return
(joined, reloaded, redrawn) asks the GM, who answers with the same spec; it lands on that second's phase, HUD level,
crystal, smoke and camera (driving the push-in if it is still on, else straight onto the rest view). A canvas torn
down mid-drive leaves the scene's remembered view on the rest view and lets go of the 3D camera claim and the fence.
Nothing is written to the world. The GM's own show runs on the GM's clock (the one its rules wait on); players use
Foundry's server time, so on a CPU-starved client they can sit a fraction of a second off the GM (measured 0.5–0.65 s
with two software-GL clients on one machine: the GM's own server-time estimate moved 0.65 s during one show).

**HUD.** The show holds the HUD curtain (`shared/hud-curtain.js`) for its whole length. Found still on screen through
the black in the WP5 stills and added to the curtain's list (2026-11-16): the conflict event's "+" emblem
(`#fu-cep-emblem`), the dominance crest's gems over a token (`.fud-dom-crest`), a spectator's "taking action…" pill
(`.fud-react-indicator`), and Alter the Story's hold bar + toast nub (`#as-layer .as-holdbar`, `.as-toast`: the gold
bar at the top; when idle its edge peeks ~5 px over the top centre all the time, an Alter Story bug of its own). Left
visible on purpose: Foundry's own sidebar / hotbar / chat (core UI; hiding them mid-session is not ours to do).

**Switches.** `globalThis.__FU_RETURN_PRE_WP6__ = true` (before a play): paint as before WP6 (one Worker, CPU veil,
whole-frame rings) for A/B on a real GPU. Rig globals: `__FU_NIDHOGG_RETURN__` (`play(spec, { clock, startAt })` on this
client only, `present(spec)` GM broadcast without rules, `rejoin()`, `live()`, `status()`, `shows()`, `plan(o)`); plan
options `{ len, pause, doneAt, burstN }`. Rigs (`tools/staging-world/`): `nidhogg-return-show.mjs` (stills on a stepped
clock; `STAGE`, `PRE=1`, `DEPTH=off`, `GRID=1`), `nidhogg-return-perf.mjs` (cost), `nidhogg-return-mp.mjs` (`PART=gm`
late start + teardown, `PART=player` GM vs player stills + broadcast, `PART=late` ask + reload), `nidhogg-crystal-mode.mjs`
(the whole cycle through the director); `tools/snapshot-runner/checks/fx-leak.js` workload `return`.

**Sound — RULED (the user's picks in the mockup's audition, v23, 2026-11-16; BUILT, uncommitted).** Mostly silence:
every other moment (glass, star, core gone, light out, the black, eyes rising, wind-up, smoke, throbs, HUD) was set to
No sound on purpose. `nidhogg-return.js` `returnSfx(P)` / `returnBed(P)`, played by the show on every client with the
shared cue rule (start = beat − peak):

| Moment | Beat (default plan) | File (peak s) | Vol |
|---|---|---|---|
| the dark closes in on the crystal (BED: fade in 0.8, loops, fade out 1.2) | 0.02 → gone 3.6 | BGS/Darkness.ogg | 0.45 |
| he roars | pierce 11.35 | Soundboard/Monster4.ogg (0.15) | 0.75 |
| his look | look 12.95 | Soundboard/Darkness3.ogg (0.15) | 0.45 |
| his eye bursts into flame | burst 13.17 | Soundboard/Fire1.ogg (0.35) | 0.55 |

Verified on the Staging World (full canvas, real GPU): bed 0.04 → 3.60, roar fired at 11.20, look 12.80, burst 12.84
(= beat − peak). A late client skips what it jumped past (and starts no bed after 0.5 s).

**Open.** Ruled for the next session (2026-11-16): a SHORTER variant for repeat returns (the full one stays for the
first), flat 2D zoom with Battle depth Off (it plays; not tuned). Not
measured: frame rate and the shader veil on a real GPU (software GL only so far). The smoke over his lower body sits
6–18 px off his sprite under the 3D camera, and near-floor drift reaches ~9 px at the screen edges (an affine fit;
a mesh warp would close it). His tail touches the left screen edge from the roar on (his token's spot). Stills-only
review: motion (smoke slide, the camera's feel) has not been judged by the user in game. The whole cycle (return →
second fall → death) is verified through the director on `FVTT_CANVAS=low` only (38/38, 2026-11-16); on `full` under
software GL the first turn alone takes ~6 min, so it needs a GPU run with the user present.

## 8d. The battle opening — RULED (2026-11-19), the user's direction verbatim in beats

Replaces the usual battle start for this fight only (built as a general "battle opening" style, keyed on the boss).

1. **The usual screen crack** (the shatter transition), but the screen does NOT break: **black smoke starts leaking out
   of several points along the crack lines** until the screen is black.
2. In the black, **a glimpse of both his eyes flashes**, their shapes briefly seen (drawn eye shapes, not the sprite),
   then back to black.
3. **4 s later: a close-up of one of his claws**, the camera panning slowly.
4. **Then a similar close-up of a wing**, flipped horizontally for variety; the wing **expands slightly** for movement.
5. **Black again**, then **his roar dispels the smoke**, showing him **full body**, the camera at **35°** to show him
   from the front.
6. **1 s after the roar ends**, the camera moves back to the battle position; the HUD shows and the start continues as
   usual (BATTLE START banner).
7. **No party / guest entrance animations.** They fade in as the camera arrives at the battle position after the roar.

Plan (2026-11-19): beats 1–2 (new pixel effects) are mocked up first; beats 3–7 (real 3D camera + live rig) are built
in game and reviewed as captures from the Staging World.

**Built 2026-11-19 (uncommitted):** general `battleOpening` actor flag + registry (`battle-director/battle-opening-styles.js`,
runtime `battle-opening.js`); shatter `crackOut` option (the glass doesn't break; contract `CRACK_OUT_CONTRACT` in
`shatter-transition.js`); Nidhogg's style `nidhogg-awakening` (`sealing-crystal/nidhogg-awakening*.js`, seam for beats 1–2
`nidhogg-crack-out.js`, a placeholder until the mockup is ported); return show `spec.opening` mode; rig motion `wingSpread`;
rig fix (a mirrored token turned the wrong way with the camera). Show clock: claw 4.0 s, wing 7.6, black 11.2, roar 12.3,
snap + reveal 13.4 (camera yaw 35°), roar ends 16.1, camera back 17.1–18.9, party fade-in 18.9, BATTLE START ~19.8.
Mockup of beats 1–2: claude.ai/artifact/Kz6JCkr7gcXnJx2g9y6Tey (v3). Staging rig `tools/staging-world/nidhogg-opening.mjs`.

**Battle standing spot — RULED (2026-11-19):** during battle his face sits at the vertical centre of the screen
area left above the HUD. Done by moving his spot further back on the floor and scaling him up so he looks the same
size as before. Ruled 2026-11-20: the crystal does **not** follow this offset — it keeps the old spot.
Also ruled 2026-11-20: opening beats 1–2 use the mockup v3 defaults (port it); Wailing Breath's card shows the total in
the headline and each share in the rows (as built); Massive divides among every actual target slot; Soul Devour gets
its own "eat the soul" animation.

## 9. Open questions (for the user)

1. Nidhogg's kit theme (§4c). HP is ruled at 600 (RULED user 2026-12-06; was 700 from 2026-11-29, 600 on 2026-11-28); MP 400 is still a placeholder.
2. ~~Who makes the Nidhogg actor and sprite~~: the user drew the sprite; the dragon actor is made (§4b).
3. Rise / sink animations (§7b) are not mocked up yet; the death is (§8).

## 10. In-game build

**Step 1 — the Crystal as live token art: BUILT (2026-11-10, uncommitted).**
`scripts/sealing-crystal/`: `crystal-render.js` (the mockup's `fx/crystal.js`, ported 1:1; the
only change is a faster triangle fill, proven pixel-identical over 282 frames incl. the death),
`soul-ball-fire.js`, `crystal-death.js`, `crystal-painter.js` (one crystal + its frame, 608 × 548
effect px, feet at 304, 424), `crystal-worker.js` (the painter in a module Worker),
`crystal-runtime.js` (the host on every client), `crystal.test.mjs` (Node checks).

- Any token flagged `flags.fabula-ultima-companion.sealingCrystal` (token or actor) is drawn as
  the crystal at its feet (the 3D camera's `drawnMap` when it runs), 1 effect px = 2 scene px on a
  110 px grid, at the token's own depth; the token's own art is drawn invisible.
- Crack stage from HP (≤ 75 / 50 / 25 % → 1 / 2 / 3): a new stage plays its crack reveal, beam
  burst and a hit; any HP drop plays a hit.
- Cost: painting 8–16 ms a frame idle, 18–28 ms dying (Node) — all of it in the Worker; the main
  thread only uploads two textures. One frame in flight at a time, at the "Effects frame rate"
  option (60 / 30). No Worker → painted on the main thread at 15 fps.
- Verified on the Staging World (Great Seal, rest framing): stages 0–3 by real HP writes, the
  token mesh hidden, the host goes with its token (`tools/staging-world/sealing-crystal-look.mjs`).

**Step 3 — the Great Seal's 3D camera preset: BUILT (2026-11-10, uncommitted).** `PRESETS.Valley_Battlemap003 =
{ horizon: -78, strength: 0.583, stage3d: { relief: true, backRow: 222, frontRow: 547 } }` + depth map
`assets/battle-depth/Valley_Battlemap003.webp` (tools/battle-depth). Horizon from two independent reads that agree:
the depth model's floor fit (-67 / -75) and the seal's rings fitted as floor circles (-80 / -86). The mockup's guess
(-590, strength 0.35) was far off. Verified in a real battle on the Staging World: the camera runs, back row drawn at
0.73, front clamped at 1.12, every named shot renders (`tools/staging-world/great-seal-3d.mjs`). ⚠ The death's
camera move (§8) was tuned on the old guess: re-rendered with the real preset, the rest framing is identical but the
crystal comes out much larger in the placed shot (13.5–15 s) — retune STAND / BACK when porting the death.

**Step 2 — the death cinematic: BUILT (2026-11-10, uncommitted).** `crystal-death-show.js` (the show, every client),
`crystal-death-camera.js` (the camera plan, pure + `crystal-death-camera.test.mjs`), `crystal-host-lib.js` (what the idle
host and the show share). Trigger: the crystal's actor carries `defeatStyle: "crystal_death"` (new external style in
`defeat-styles.js`); the director's defeat plays the show on every client and removes the token once the white has
cleared (22.4 s); the show outlives the token (embers to 28 s). It owns a larger painter frame (1120², for the burst),
turns the arena pitch black above the backdrop, plays the screen beats on a DOM overlay (crack flash, dip, hero frame,
green arena light, white-out, shake), drives the 3D camera from its own clock (`camera.claim` + `camera.set`, new in
`battle-stage-3d.js`), and fades the GM desk / player HUD / round bar / token overlays and hides the other battlers
while the camera stands. Camera retuned for the real preset: the stand's lens is SOLVED so the crystal is 74 % of the
screen height (what the user approved in the mockup). Off the 3D camera the crystal stays put (mockup camera-off).
Verified on the Staging World (Great Seal, real battle, 3D camera): stepped through 24 beats with screenshots, clean-up
after the end; and through the director (a flagged staging actor struck to 0: the show starts, the token goes 24.5 s
later). Rigs: `tools/staging-world/crystal-death-show.mjs` (PART=A stepped, DIRECTOR=1 the real defeat).
Open: the death paints ~20–25 ms a frame in the Worker (≈30–40 fps), the pours need cutting for 60; what follows the
white (victory screen or not) is still the director's usual victory; no sound yet.

**The battle's ending — RULED (2026-11-11), BUILT (uncommitted).** Full white → hold 5 s → fade to black (1.5 s) →
the GM's battle-end prompt above the black → a quiet result screen → the party is put at the battle's return point. The
music stops on the killing blow. Built as general parts, none of them naming this fight:
- Defeat style keys (defeat-styles.js): `startOnHit` (now also on `crystal_death`), `stopsBgm` (the GM cuts the battle
  BGM the moment the defeat begins, restarts it if the defeat is undone), `battleEnd: { quiet }` (read by the
  orchestrator). External players get `lastFoe`; external styles are no longer slowed as the finisher.
- The death show's ending "black" (crystal-death.js `ENDING`, `endingScreen`, `ENDING_BLACK_AT` 26.3 s) when the crystal
  is the last foe; the removal (so the battle end) waits for the black. Not the last foe → the old clear-back. The black
  stays until the scene change (canvasTearDown) or `releaseCrystalBlack` (GM's `fu-director-stopped` → socket).
- Battle end: the prompt opens with music + pan unticked and sits above the black (z 10060, !important); the result
  screen skips the level-up sound (EXP ticks stay).
- Return point: payload `context.return = { sceneId, x, y }` → the prompt's default return scene; the transition moves
  the party token there (teleporter cross-scene). Event Start Battle rows: new "Return to" + "Arrive at" (door tile id,
  marker token, "x, y", blank = spawn). `fu.battleEnd` now carries `returnSceneId`.
Verified on the Staging World (`tools/staging-world/crystal-ending.mjs`, run results/crystal-ending4): white held, black,
removal after black, prompt above black + quiet + return scene default, result screen quiet (6 ticks, 0 level-up sounds
with 5 level-ups), party landed at the point, overlay gone. Timing on the real GPU (run results/crystal-ending5-gpu, all 24 checks PASS): the death begins 0.03 s and the music cut is confirmed 0.04 s after the damage write; black at D 26.4, removal and prompt right after. (The software-GL runs were ~1.2 s late on every timer and cannot judge timing.) The crystal actor (Nidhogg) must be Soldier/Elite with no creature_defeated rows of
its own, or the on-hit start (and with it the early music cut) falls back to the settle.
**"Outside" — RULED (2026-11-11):** the Underground Area (`Valley_Map009`, `09CApvaBfOesGfbp`), on the node just before
the Nether Bridge: tile `DbXpdY0hHtGbDCPX` (centre 1289, 1921; its one link goes to the Nether Bridge door
`pS0b6DNaLc7WBw7S`). On the Nidhogg Start Battle row: Return to `Valley_Map009`, Arrive at `DbXpdY0hHtGbDCPX` (a node on a
dungeon map is landed on with the party token offset, as a walk does).

**The fight loop — BUILT (2026-11-12, uncommitted) as the general Boss Cycle.** The user asked for it not to be a
Nidhogg special case: any boss with a CORE (defeat the boss to expose the core for a round, break the core to win) is
now DATA on the boss actor, `flags.fabula-ultima-companion.bossCycle`, run by `battle-director/boss-rules/boss-cycle.js`
on the generic boss-rule seams (`boss-rules.js`). Nidhogg's settings (written by
`tools/fvtt-playwright/scripts/_author-nidhogg-crystal.mjs`):
`{ core: <Nidhogg crystal id>, exposeRounds: 1, cutRound, carryRoundEffects, holdConflictEvent, clearStatusesOnDown,
onDown: { conflictEventAction: "destroyAllFragments" }, returnHp/Mp: "full", roundLabel: "Crystal Round",
transition: { first: "nidhogg-fall-first", repeat: "nidhogg-fall-repeat", return: "nidhogg-return" (§8c) }, stage: "core-hp-quarters",
voidWhileExposed: true }`.
- Named pieces (`boss-cycle-styles.js`): transitions (a show + its beats `down` / `hidden` / `reveal`; Nidhogg's fall
  registers both variants in `nidhogg-fall-show.js`; `return` plugs in the same way) and stage readers.
- **`BOSS_STAGE`** (formula identifier): Nidhogg = the crystal's cracks, 0 intact, 1 / 2 / 3 at or below 75 / 50 / 25 %
  of its HP — his kit escalates on it (§3). 0 in any battle no rule claims.
- The crystal actor **"Nidhogg"** (`nR6asin3do1U1eLj`, Current Dungeon): Soldier, no items, activation 0, immune to
  every status, **weak to all nine damage types and every weapon at 100 %** (ruled 2026-11-12: nothing can add a
  weakness), unlinked, `sealingCrystal` + `noRewards` + `defeatStyle: crystal_death`. HP 1500 (RULED user 2026-11-29; was 2000 earlier the same day: measured Crystal Rounds average about 410 damage, about 720 with nobody down and the minion alive, and no Zero Power bursts: tools/handoffs/nidhogg-balance-sim-run8-2026-11-29.md); before that 2000 ('for now'; raised after a per-character damage analysis put the party at about 900 in one all-in Crystal Round and about 330 per round on the dragon: tools/handoffs/dps-*-2026-11-29.md); was 900 (RULED 2026-11-28), 2500 before / DEF +0 is a placeholder.
- General pieces it uses: Out of Play (`out-of-play.js` + `out-of-play-render.js`), the HUD curtain
  (`shared/hud-curtain.js`), `noRewards`, Soul Tithe's `destroyAllFragments` action, the arena void source.
- Arena: Valley_Battlemap003's conflict event set to Soul Tithe (ruling 8).
- Verified on the Staging World (`tools/staging-world/nidhogg-crystal-mode.mjs`): crystal spawned out of play, a fall
  with a fragment on the field (destroyed + refunded), no victory on his 0, the cut round (no round_end, no lock), the
  Crystal Round (party only, crystal targetable, dragon out of play), his return (full HP/MP, 4 turns), a second fall,
  the crystal broken → its death. A sweep that put "KO" on the down dragon at every turn_start was fixed
  (`sweepDefeat` skips out-of-play / rule-owned falls). Tests: `boss-cycle.test.mjs`.
- Known: his actor is LINKED, so HP he ends a lost battle with carries into the next attempt; the event that starts
  the battle should set him to full.

**Not yet:** the crystal-phase darkness / void for the idle crystal (beams then pass the floor line), turning the idle
crystal with the 3D camera's line of sight, the Crystal actor (Nidhogg, the body), the fight loop (§2, §6). The dragon actor is made (§4b).
