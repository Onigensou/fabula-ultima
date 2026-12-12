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
| 2026-12-12 | HP 1500→1250, start 21% (263) / bar heals 79%; DEF 18 / MDEF 18 (playtest 12-12: was 16/15, raised to test accuracy); every weapon EF 200 (keeps 9 VU, so weapons x4) | user metric: full focus + lucky opener may destroy it, else it stands up hurt; partial → normal-tank HP | user | full focus: destroyed 2/6 (opener leaves 0-17 HP), else Colossus 39-63%; escorts-first ~45-89% |
| 2026-12-12 | Playtest takes 5-12 (recorded): start 268 → 273 → 283 (bar heals 77.36% = 967), DEF/MDEF tried 19, 20/20, back to 18/18; Reassemble bar 12 → 10 (1 round); Rebuilding text rewritten (start HP, 1 round) | every kill = Keren High Speed + Zarg High Speed + Zarg's round-1 turn (Zarg never missed, ~172-190 a hit = x4 on a big flat bonus); user: kills depend on the opener window, after that the party can't outpace the heal, so a 1-round bar lets them plan round 2 | user | playtest recorder (battle log + fcplay-rec) |
| 2026-12-12 | Playtest takes 1-4: start 263 → 268 (opener Keren 76 + Zarg 190 killed it by 3 HP; +5 = one more high-die point needed, ~-10pp); bar heals 78.56% (982); immune to Poison damage + body/mind statuses (bleed, blind, dazed, despair, panic, berserk, fatigue, hypothermia, paralyzed, petrify, silence, wither; on top of charm/confused/enraged/envenomed/frightened/poisoned/shaken/zombie) | user: full focus + lucky accuracy may kill it, otherwise hard to stop; flavor: a pile of iron | user | manual playtest |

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
      "id": "bar-10",
      "item": "Rebuilding",
      "table": "effect_table",
      "row": "rb_gauge",
      "field": "gauge_x",
      "equals": "10",
      "why": "1 round (user 12-12: the Colossus is up for round 2, so the party can plan it)."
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
