// scripts/refinement-system/refine-hp.js
//
// Current HP follows a Max HP change (user-approved rule 12-06, genre
// convention: Pokemon level-ups, Slay the Spire). 12-05 live: Zarg's +4
// Rakshasa Armor went 123/123 -> 123/143 and was topped up by hand.
//
//   Max HP up by X   -> current HP up by X   (a full character stays full,
//                       a wounded one keeps the same wound)
//   Max HP down by X -> current HP down by X, never below 1, never above max
//   current HP <= 0  -> unchanged (gear never revives a fallen character)
//
// Flat both ways on purpose: "gain adds, loss only caps" lets an unequip +
// re-equip heal for free (50/100 -> equip +50 -> 100/150 -> unequip -> 100/100).
// One rule for every Max HP change from gear: refinement now, equip changes later.
//
// Pure; a classic script (window["oni.RefineHp"]), tested by refine-hp.test.mjs via node:vm.

(() => {
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

  /** New current HP after Max HP went from maxBefore to maxAfter, or null when it stays. */
  function hpAfterMaxChange({ hp, maxBefore, maxAfter } = {}) {
    const cur = num(hp), before = num(maxBefore), after = num(maxAfter);
    if (cur == null || before == null || after == null || after === before) return null;
    if (cur <= 0) return null;
    const next = Math.min(Math.max(1, cur + (after - before)), Math.max(1, after));
    return next === cur ? null : next;
  }

  globalThis["oni.RefineHp"] = { hpAfterMaxChange };
})();
