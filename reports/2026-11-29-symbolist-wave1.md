# Symbolist wave 1 (2026-11-29)

Symbolism plus the Symbols of Truth, Forbiddance, Metamorphosis and Rebirth (High Fantasy Atlas p.147-151), with the approved animations.

## What ships
- **A symbol is an Active Effect on its bearer**: `flags.fabula-ultima-companion.symbol { key, code, choice, chip, npcOnly }`, `aeFamily: "symbol"` (one per creature, any caster), `crossScene` + `directorPermanent`, no buff / debuff tag. Owner = `directorAppliedBy`. Templates sit on the world's "Symbol of ..." items, found by code (symbol number x 100 + choice).
- `battle-director/symbols.js`: limit (SL + 1), room, destroy, NPC defeat cleanup, Truth circle, Forbiddance before the action. API `FUCompanion.api.symbols`.
- `battle-director/symbol-mark.js`: the glyph over the bearer's head (battle only).
- Effect kind **`place_symbol`** (`symbol_code`, `symbol_fx`: inscribe / stamp / load). `free_action` gets `free_no_damage`; its on-hit effects read the granting chain's variables.
- Plate item "Symbols n / limit": destroy your own at any time.
- Migration `2026-11-29-symbolist-wave1`: animation carriers, symbol effects, Symbolism's rows. Rules text is not touched.

## Engine changes others may notice
- Action-kind filters see spells as `skill`. Truth and Forbiddance use `ACTION_IS_OFFENSIVE_SPELL` / `ACTION_IS_SPELL` / `ACTION_IS_SKILL`. The payload for creatures that become targets mid-card now carries `actionSkillType` and `actionIsCheck`.
- A Guard has no `attackerActorRef`, so "when I act" rows never match it. Left as it was (Envenomed, Thread the Horns rely on it); only Symbol of Forbiddance (Guard) is scanned with the real actor.
- Forbiddance fires at the start of ANIMATION, not at RESOLVE. A bearer its loss defeats never acts (`negated`).
- `move-engine`: `cfg.variantClips`, `cfg.casterPoses`.

## Tests
- Runner sim battles (`tools/snapshot-runner/checks/symbolist-w1*.js`): self, ally, free attack (no damage, stamp on hit), replace, limit, all Forbiddance kinds except Objective, loss before the action, KO by the loss, Truth per bearer on attacks and offensive spells, Rebirth at 1 HP, NPC defeat, Study +2, species override, IP cost with Deep Pockets. `symbolist-w1.js` and `symbolist-w1b.js` each have fights with the wrong setup (Rebirth; Forbiddance): `symbolist-w1c.js` covers them.
- Skill gate: compute 711 / 711 identical to main; simulate 14 differences, main against itself 15 (timeouts and dice; the 2 Symbolism entries are new).
- Real server, copy of the world: migration ran, second run changed nothing.
- GPU playback of every clip: lengths within 60 ms of plan, 57-59 fps.
- Not tested: Forbiddance (Objective), a free attack that misses, the Barrage copies, a player client.

## Differences from the mockup
- Free attack: the weapon's own attack animation plays between painting and stamping; the mockup's arrow is not used.
- Symbols can only be created in battle. Symbols on enemies end with the battle.
- Rebirth flattens the 3D board during its camera move.
