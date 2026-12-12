# Iron Colossus — the super tank

> **Status: draft.** Seeded 2026-10-21 from the 2026-08-29 roster notes and the user's
> 2026-10-20 concept. Stats are read live from the world — the world wins.

## Identity & role

- Actor `FLy3XRr40wNRmYxV`, folder Monster / Fafnir Castle. L52 CONSTRUCT/GOLEM **elite**.
- Fafnir Castle **tank**: 5 Encounter rows, always with escorts (Dire Orcs, Succubi, Death
  Gazer, Dragon Guards + Imps).
- Token deliberately bigger than Gigas (2.77) — it is the wall.

## Concept

**Countdown tank** (user, 2026-12-12). It enters as the **Iron Scrap Pile**: huge HP, weak to everything, does nothing, while a locked Reassemble bar fills (1 round) and the pile, starting low on HP, heals in step with the bar so it is at 100% when the bar fills if nobody touches it. Full bar → it becomes the **Iron Colossus** at the same HP %. Damage poured into the pile carries over; ignore it and the Colossus stands up whole and is very hard to bring down.

## The gimmick

- **Protect** (the Guardian skill, user 12-12): once per turn it steps in front of an ally. Its AI (monster-reaction-autopilot.js) uses it when exactly one ally is about to be hurt and it is not already a target; several allies hit = left to the GM. Auto Protect is retired to a world Item (NPC Skill) for later monsters.
- **Iron body, the pile's opposite:** VU Ice / Bolt / Earth, RS Physical / Air / Dark / Fire / Light, IM Poison; weapon EF 200 Arcane / Heavy / Flail / Brawling, 50 Bow / Firearm / Dagger / Sword. No damage reduction: the resistances do that job. The casters (Ice, Bolt, Earth) and the heavy weapons are the answer.
- The choice: kill escorts while they can still be targeted, or pour damage into the pile.

## Decision log

| Date | Change | Why | Decided by | Result |
|---|---|---|---|---|
| 2026-08-29 | Built as tank (~4.4 TP elite, cheap DPS) | tank archetype, Gigas precedent | user (spec) | — |
| 2026-10-20 | Concept restated: 4 actions at 100% efficiency; measured HP 480 proposed | rows stall (party has no heavy weapon) | user | options b/c NOT applied |
| 2026-10-21 | Grinding Quake repeating every turn its condition holds: accepted | "already in the design when the monster is created" | user | audit pattern lint → intended |
| 2026-10-31 | Golem Fist 6% added to steal, (Empty) 42 → 36 | Galvanize Golem was its only source and became a cave beast | user | — |
| 2026-12-12 | REWORK: spawns as Iron Scrap Pile (1000 HP, DEF/MDEF 6, VU all; Reassemble bar 1.2 rounds, +15 HP every creature turn) → transform_into Colossus at the same HP %. Colossus 900 HP, DEF 16 / MDEF 8, VU Bolt + Earth, Physical/Earth RS dropped, Arcane EF 150, Auto Protect (declared attacks on allies hit it once; hit-all/random not), Riveted Plating 25% DR; Siege Fist 34→44, Quake 20→26, Stomp 16→22; row 15 cut to Gazer/Scrap/Succubus | user's rework: DPS the scrap before it stands up, the damage % carries over | user | runner batch b1 |
| 2026-12-12 | Riveted Plating removed; Siege Fist 115→138, Grinding Quake 90→108, Seismic Stomp 66→79 (+20%) | user: 4-5 rounds is a normal fight, 6-7 too long (with plating the ignore-the-pile case ran 6/7/8) | user | runner no-plating +20%: ignore-pile 3/3/8 rounds, escorts-first 5/4/2, 0 KO, lows Keren 11%, Hina 38% |
| 2026-12-12 | Iron body (user): VU Ice/Bolt/Earth, RS Physical/Air/Dark/Fire/Light, IM Poison; EF 200 Arcane/Heavy/Flail/Brawling, 50 Bow/Firearm/Dagger/Sword. Auto Protect → Protect + monster reaction autopilot. Takes its full 2 turns on the round it stands up (transform_into fix). Bar 1 round | user: lots of resistance, the opposite of the pile's weak-to-everything; 3 VU on an elite is the user's call (audit rule says 1) | user | runner p1: Protect fired 1-3x per fight covering lone escorts; v1 worst case 6/7/8 rounds, 0 KO |
| 2026-12-12 | TUNE (playtest + runner): HP 900→1350, DEF 18 / MDEF 12, Arcane EF 200, 2 turns/round; Siege Fist +9/115 (~123), Grinding Quake +7/90 (~98 all), Seismic Stomp +7/66 (~74, up to 3) + Slow. Stop immunity built in code (flag immuneTurnLoss) but NOT used here: 2 turns instead | user: overtuned because it arrives 1.2 rounds late; ignore-the-pile case may be hard; pressure via DPS + accuracy (it whiffed on Blanche) | user | worst case (stands at 100%): 5,5,5,7,11 rounds, 1 KO, lows 50-68% |

```json dossier
{
  "monster": "Iron Colossus",
  "actorId": "FLy3XRr40wNRmYxV",
  "status": "draft",
  "aliases": [
    "Colossus"
  ],
  "updated": "2026-12-12",
  "role": "Fafnir Castle tank: arrives as the Iron Scrap Pile, then guards its escorts (5 Encounter rows)",
  "exceptions": [
    {
      "rule": "basic-attack-min",
      "action": "Siege Fist",
      "why": "Tank archetype: cheap damage, paid in denial — the escort does the killing (Gigas precedent).",
      "decided_by": "claude",
      "date": "2026-08-29"
    },
    {
      "rule": "resisted-min",
      "action": "Siege Fist",
      "why": "Same tank trade: its hits are meant to be soft.",
      "decided_by": "claude",
      "date": "2026-08-29"
    },
    {
      "rule": "pattern",
      "why": "Grinding Quake firing every turn its condition holds (the cooldown never applies) is part of the design from when the monster was created.",
      "decided_by": "user",
      "date": "2026-10-21"
    }
  ],
  "invariants": [
    {
      "id": "bolt-vulnerable",
      "affinity": "bolt",
      "equals": "VU",
      "why": "Kept by the user in the 12-12 rework."
    },
    {
      "id": "earth-vulnerable",
      "affinity": "earth",
      "equals": "VU",
      "why": "Rework 2026-12-12: weak to Earth (and Arcane EF 150)."
    },
    {
      "id": "ice-vulnerable",
      "affinity": "ice",
      "equals": "VU",
      "why": "User 12-12: weak to Ice, Bolt and Earth; everything else resisted."
    }
  ],
  "blind_spots": [
    "Mindscape models neither the Scrap Pile's Reassemble bar nor transform_into nor the monster Protect autopilot: use the snapshot runner (fc-fight9/10.tpl.js)."
  ],
  "open_questions": []
}
```
