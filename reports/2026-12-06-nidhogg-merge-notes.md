# Nidhogg batch merge: 3 things on your side (12-06)

For: sarunphat. Your 48d59f91 (Nidhogg batch + world "600 HP, Soulflare cooldown 1") was merged into main as
`27817d0c`, together with our gear skill level work (see `2026-12-06-gear-skill-level.md`).

## How it was merged (nothing of yours changed)
- **World:** your Nidhogg record (`!actors!UfL16aNJqFM6Zw55`) was copied byte-for-byte into our actors store
  (`33ef2021`); every other actor key was already identical to yours. Your store files were not used, so each store
  keeps one MANIFEST. Our host save slot 1 got the same Nidhogg values (600/600, action pattern row 5 cooldown 1).
- **Code:** your files taken as-is. No file was changed on both sides; the result equals `git merge-tree`.
- Your next pull is a plain fast-forward.

## 1. `tools/fvtt-playwright/lib/prompt-answerer.js` is missing (blocks the runner for everyone else)
Your `lib/foundry.js` now imports `./prompt-answerer.js` (`installPromptAnswerer(page, cfg.autoAnswer ...)`), but the
file is in no commit. On any other machine every tool that loads `foundry.js` (snapshot runner, fvtt-playwright)
stops with `ERR_MODULE_NOT_FOUND`. Please commit it. (For our checks we used a temporary empty stand-in, deleted
afterwards; nothing of it was pushed.)

## 2. `soul-fx-intake.test.mjs` needs a file only you have
Fails here with: `FAIL port: the show's inner is readable (set WI_INNER)` for
`tools/anim-studio/lib/nidhogg-shots/wailing-inhale.inner.js` (not in the repo). 116 passed, 1 failed. Either commit
the file or make that check skip when it is absent.

## 3. `soul-fx-linger.test.mjs` cost check fails on this PC
`FAIL cost: a steady drawn fire adds under 0.12 ms per frame over a plain one (median) 0.136 (avg 0.165)`, 3 runs out
of 3. 65 passed, 1 failed. Your call: a looser limit for slower machines, or a real cost to look at.

## Notes
