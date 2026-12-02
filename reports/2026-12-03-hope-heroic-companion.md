# Hope and Heroic Companion automated; heroic spells typed Spell on every copy

For: sarunphat. Touches `skill-formulas.js` (one identifier), `skill-effects.js` (one apply_ae option),
`levelup-choices.js` (one choice entry), and one data migration.

## What was wrong
- **Hope** (Spiritist Heroic spell) was text only on every copy, and the Spiritist class sheet's and Hina's copies were
  typed Active, so they never reached the Spell menu.
- **Comet**'s Entropist class-sheet copy was typed Active too (wave 3 set its rules but not its type): a future
  Entropist picking it would not get a Spell.
- **Heroic Companion** (Wayfarer Heroic) was text only.

## What changed for the table
- **Hope**: choose a defeated ally on the battlefield (not a summon); they get back up with HP equal to their Crisis
  score (half their max HP), with the shared revive cinematic (Phoenix Feather's).
- **Heroic spells are one item**: the Heroic IS the spell (`isHeroic` + skill_type Spell), like Volcano, Numen and
  Abyss. The level-up Heroic pick grants it; unlearning, a refund or a save-load rollback removes it, spell and Heroic
  together. Every copy of Hope, Comet and Volcano is now typed Spell.
- **Heroic Companion**: at the start of every conflict, the owner's linked companion (Faithful Companion's creature,
  e.g. King Gorger) gets +10 max HP and the chosen Attribute one die size higher (max d12), for the scene. The
  Attribute is a level-up choice (like Bane Oils' species). The extra Skills stay a table conversation (user's call).

## Code (branch feat/hope-companion)
- `skill-formulas.js`: `IS_MY_COMPANION` (per candidate: the reactor's persistent "companion" summon; a gear
  companion spawned for one conflict, the Mantle's hawk, reads 0).
- `skill-effects.js` apply_ae: a template flagged `bakeOnTarget` bakes its formulas against the receiving creature
  instead of the caster. The companion bonds need it: HP = Faithful Companion's own formula + 10, die = base + one size.
  They are overrides, not adds: a companion's props are stored as text, and an ADD glued "64" + "10" into "6410".
- `levelup-choices.js`: `heroiccompanion` (four marker effects "Heroic Companion: <Attribute>", the picked one sets
  `FLAG_HEROIC_COMPANION_<DEX|INS|MIG|WLP>`).
- Migration `2026-12-03-hope-companion`: every copy by name. A choice marker's on/off is never touched.

## Checked (throwaway-world sim)
- Heroic Companion on Blanche (a test copy; she does not own it) with Might picked: King Gorger Might d8 → d10, max HP
  64 → 74. Without the Heroic: unchanged.
- Hope: Blanche's clone at 0 HP (Defeated) → Hina casts Hope → HP set, Defeated removed, pose KO → idle.
- skill-regression A/B (504 skills): 501 identical; the 3 differences are the intended Active → Spell fixes. Level-up
  unit tests pass. A second migration run: nothing.
