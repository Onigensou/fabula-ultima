# Iron Scrap Pile — the Colossus before it stands up

> **Status: draft.** Created 2026-12-12 with the Iron Colossus rework. Stats are read live from the world — the world wins.

## Identity & role

- Built by migration 2026-12-12-fafnir-roster-tune as a twin of the Iron Colossus (same rank, level, rewards, loot, steal list), minus its kit.
- Spawns in every Fafnir Castle Encounter row that used to hold the Iron Colossus.

## Concept

A countdown, not a fighter: it does nothing while the Reassemble bar fills. See the Iron Colossus dossier.

## Decision log

| Date | Change | Why | Decided by | Result |
|---|---|---|---|---|
| 2026-12-12 | Built: 1000 HP, DEF/MDEF 6, VU all nine elements, Lie Dormant, Rebuilding (conflict_start bar 12, +15 HP each turn start), Reassemble → transform_into Iron Colossus | user's rework | user | runner batch b1 |
| 2026-12-12 | Heal reworked (user): 1500 max HP, starts at 375 (25%); the Reassemble bar heals 75% of max HP in step with its fill (gauge_regen_pct), so an untouched pile is at 100% when the bar fills and every point of damage stays off. Flat +15 per turn removed | user's design | user | runner batch b3 |

```json dossier
{
  "monster": "Iron Scrap Pile",
  "actorId": "4xMbDdESWetXP5fo",
  "status": "draft",
  "aliases": [
    "Scrap Pile"
  ],
  "updated": "2026-12-12",
  "role": "Iron Colossus's first form (Fafnir Castle)",
  "exceptions": [
    {
      "rule": "basic-attack-min",
      "why": "Does nothing on purpose: the Reassemble countdown is the threat.",
      "decided_by": "user",
      "date": "2026-12-12"
    }
  ],
  "invariants": [
    {
      "id": "reassemble-into-colossus",
      "item": "Reassemble",
      "table": "effect_table",
      "row": "ra_into",
      "field": "transform_actor",
      "equals": "Actor.FLy3XRr40wNRmYxV",
      "why": "The pile must become the Colossus."
    },
    {
      "id": "bar-12",
      "item": "Rebuilding",
      "table": "effect_table",
      "row": "rb_gauge",
      "field": "gauge_x",
      "equals": "12",
      "why": "1.2 rounds (user)."
    }
  ],
  "blind_spots": [
    "Mindscape cannot model the bar, the regrowth or the transform: use the snapshot runner."
  ],
  "open_questions": [
    "Real sprite: ChatGPT draft in the user's chat 'Draw Iron Scrap Pile'; placeholder = Colossus art tinted #6e6a66."
  ]
}
```
