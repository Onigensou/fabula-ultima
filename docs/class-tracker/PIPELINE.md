# Class pipeline: how to take a class to "complete"

The tracker is [TRACKER.md](TRACKER.md). It is generated, so don't edit it by hand. Claims and notes go in [classes.json](classes.json).

## What "complete" means

A complete class plays like a real video game. A player picks the class and its skills in Level Up, and everything works at once:

- No gameplay logic gaps: every class skill and every Heroic Skill does what its text says, with no GM adjudication.
- Every action has its own animation (an Active skill or a spell). The generic default animation does not count.
- Level-up hands out the **class-sheet copy** of a skill, not the world master. Both must carry the logic and the animation.

## Stages

| | Stage | Meaning |
|---|---|---|
| 🔴 | Mostly text-only | Under half of the counted skills carry any automation |
| 🟡 | Partial | Half or more automated. Usually the skills a party member owns were done first |
| 🟣 | In progress | Someone has claimed it and is working on it (set in classes.json) |
| 🔵 | Anims owed | Every counted skill is automated; some actions still play the generic animation |
| 🟢 | Complete | Logic and animations are both measured as done |
| ✅ | Verified | Complete, and checked at a real table (`verified` date in classes.json) |

Prototype classes (actor folder `Classes / Prototype Classes`) are listed apart. They are not published to players and need a balance pass first. **Ask the project lead before claiming one.**

### What the numbers measure (and don't)

- **Logic** = counted skills that carry any automation, found by `tools/carrier-scan` (table rows, Active Effects, own damage, code-backed by name...). It does not prove that every line of the text works. Read the skill before you call it done.
- **Anims** = Active skills and spells with their own `animation_script`, play-animation row, takeover flag, or code-played animation (`codeAnimations` in classes.json).
- **Not counted** = narrative/GM skills kept as text on purpose (`notCounted`) and spell-list holders (`spellListHolders`). To add one, put it in classes.json with a reason.
- **Shared Heroics** = text-only Heroics on several class sheets. One fix ticks every class listed. Claim it in `sharedHeroics`.

## Workflow

### 1. Claim
1. `git pull`.
2. Check that `owner` is empty for the class in classes.json. One owner per class.
3. Set `owner`, `branch` (`feat/<class>`) and `stage: "In progress"`, then run the tool (below).
4. Commit `claim: <Class>` and push, so the other dev sees the claim before you start.

### 2. Build (the full class pipeline)
1. **Study the rules.** For book classes, use the PDF text and keep book wording. For custom classes, do a balance pass first. Also audit the world: the class actor, the world master skills, the class-sheet copies, and party copies. Run `node tools/class-audit/bin/class-audit.js --class <Class>` for the per-skill list.
2. **One tuning page** for the class: a rules digest, the automation plan per skill, and the open decisions. The project lead reviews it.
3. **Logic first: ALL class skills and Heroic Skills.** Patch the world master **and** the class-sheet copy.
4. **Animations after the logic works**, reviewed as a mockup, then ported exactly. Patch the animation onto the class-sheet copies in the same commit.
5. **Class HUD gauge** only if the class needs one to be playable.
6. Migration, real-server first boot, and the save-slot patch for party members who own the skills.

### 3. Finish
1. Close the game and run `node tools/safe-edit/bin/world-export.js export`. The tracker reads the export.
2. Run `node tools/class-audit/bin/class-audit.js` and check that the class reached 🟢.
3. Clear `stage`, keep `owner`, update `note`, then commit the tracker with the class.
4. After a real-table check, set `verified` to the date. The class shows ✅.

## Tool

```
node tools/class-audit/bin/class-audit.js            # rewrite TRACKER.md
node tools/class-audit/bin/class-audit.js --check    # exit 1 if TRACKER.md is stale
node tools/class-audit/bin/class-audit.js --class Reaper
node tools/class-audit/bin/class-audit.js --json     # every measurement
```

Game closed. It reads `worlds/fabula-ultima-2/_authored-export` and changes nothing except TRACKER.md.
