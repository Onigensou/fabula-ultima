# Succubus — turns a party member against the others

> **Status: draft.** Seeded 2026-10-21 from the 2026-08-29 Fafnir Castle roster notes
> (placeholder) and the 2026-10-20 balance pass. Stats are read live from the world.

## Identity & role

- Actor `bnem1vdA6Bv3mBVx`, folder Monster / Fafnir Castle. L50 DEMON soldier.
- Fafnir Castle **debuffer**: 5 Encounter rows (with Dire Orc, Death Gazers, Iron Colossus).

## The gimmick

- **Charm:** DL15 INS+WLP save → Charmed + **Deadly Temptation** (a rider on the universal
  Charmed AE, so player Charm IM/RS and cures still work): the victim must spend their action
  harming an ally.
- **Draining Kiss:** Dark damage, heals half of what it deals.

## Decision log

| Date | Change | Why | Decided by | Result |
|---|---|---|---|---|
| 2026-08-29 | Built (placeholder); Charm + Deadly Temptation rider | debuffer | user (spec) | rider resolution live-verified |
| 2026-10-20 | Draining Kiss 32→48, Rake 18→34 | too-weak pass | user | Rake text still says "light" |
| 2026-10-21 | Charm repeating every turn its condition holds: accepted | "already in the design when the monster is created" | user | audit pattern lint → intended |
| 2026-12-12 | Draining Kiss 48→62, Rake 34→44 (text: no longer 'light'); Charm priority 9→6, cooldown 2→0 (~60% Charm / 40% Kiss) | damage raise; Kiss/Rake never fired (Charm exclusive); 'used a lot, not always' | user | runner batch b1 |

```json dossier
{
  "monster": "Succubus",
  "actorId": "bnem1vdA6Bv3mBVx",
  "status": "draft",
  "updated": "2026-12-12",
  "role": "Fafnir Castle debuffer (5 Encounter rows)",
  "exceptions": [
    {
      "rule": "pattern",
      "why": "Charm firing every turn its condition holds (the cooldown never applies) is part of the design from when the monster was created. Superseded 2026-12-12: Charm now shares the pick with Draining Kiss (priority 6, cooldown 0).",
      "decided_by": "user",
      "date": "2026-10-21"
    }
  ],
  "invariants": [
    {
      "id": "charm-rides-universal",
      "item": "Charm",
      "table": "effect_table",
      "row": "sc_hold",
      "field": "ae_template_ref",
      "equals": "Charmed",
      "why": "The universal Charmed AE, so player IM/RS and cures still apply."
    },
    {
      "id": "charm-temptation-rider",
      "item": "Charm",
      "table": "effect_table",
      "row": "sc_tempt",
      "field": "ae_template_ref",
      "equals": "Deadly Temptation",
      "why": "The 'attack your ally' half."
    },
    {
      "id": "kiss-heals-half",
      "item": "Draining Kiss",
      "table": "effect_table",
      "row": "sk_drain",
      "field": "grant_amount",
      "equals": "ceil(HP_DEALT * 0.5)",
      "why": "Heals half the HP damage (0 on MP damage)."
    }
  ],
  "blind_spots": [
    "The Charm save leg dispatches to players' clients — never exercised solo-GM.",
    "Mindscape does not simulate Deadly Temptation (Board card marks it)."
  ],
  "open_questions": []
}
```
