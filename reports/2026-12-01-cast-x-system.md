# Cast X (2026-12-01, v1.0.718)

System only. No item, class or monster uses it yet; their text still says "Channel".

## What it does

A Skill or Spell whose `cast_time` is 1-30 does not go off when declared. The cost is paid, targets are picked, the turn
is spent, and a Cast bar fills as the round goes on.

| Rule | Detail |
|---|---|
| Round clock | A round is worth 10 points, split over its turns (a Free Round: 5) |
| Cast Speed | 100% + 5% x (DEX die + INS die - 16), AE key `cast_speed`, held between 50 and 200 |
| Own turn while casting | The turn is spent: its share + 5 points. If that fills the bar, the move goes off |
| Full on another's turn | Goes off before that creature acts; the caster keeps their turn |
| Break check | On damage: MIG + WLP + Focus (`cast_focus`) vs 5 + ceil(damage x 4 / Level). Action-locking statuses and KO break it |
| Cost | No refund on a break; refunded when the battle ends |
| Lost targets | Replaced automatically |
| Reactions | New trigger `creature_starts_casting`; the usual use/damage triggers fire when it goes off |

State: the "Casting" AE, `flags["fabula-ultima-companion"].cast`. Delete option `fuCast`; a rewind restores with
`fuRestore: true` (`keepId` is on every create, so it cannot mark a rewind).

## Files

- New: `battle-director/cast-x.js` (engine), `cast-x-rules.js` (pure rules + unit tests), `cast-bar.js` (bar, circle, sounds).
- Hooks into: `state-handlers.js`, `persistence.js`, `action-card.js`, `battler-pose*.js`, `enemy-autopilot.js`.
- Migration `2026-12-01-cast-x-system`: `cast_time` field, trigger option, keyword and status renamed to Cast / Casting.
- `tools/safe-edit/bin/_add-casting-pose-sprite-row.js` (sheet sprite row): NOT run yet.

Needs a server restart and one GM boot for the migration.

## Checked

- `tools/snapshot-runner/checks/cast-x.js` 14/14, `cast-bar-look.js` 23/23, rules unit tests 12/12.
- Real server with GM + player: first-boot migration, same bar on both, reload of each mid-Cast (points paid once).
- Skill regression, 504 skills, 3 branch runs vs 2 main runs: no skill differs.
- Full unit tests: 5 files fail, the same 5 fail on main.

## Not covered

- Weapon Attacks cannot be Cast moves. Menu picks are asked when the move goes off.
- Mindscape does not model Cast yet.
- Not tested at a real table: Free Round, multi-turn bosses, a reaction on `creature_starts_casting`.
