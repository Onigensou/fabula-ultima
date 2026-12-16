/**
 * Monk Soul Bead rules (monk-rules.js). Run: node monk-rules.test.mjs
 */
import * as R from "./monk-rules.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};

// limit
eq("d6 → 3", R.limitFor(6), 3); eq("d8 → 4", R.limitFor(8), 4); eq("d10 → 5", R.limitFor(10), 5); eq("d12 → 6", R.limitFor(12), 6);
eq("d4 floor 3", R.limitFor(4), 3); eq("d20 cap 6", R.limitFor(20), 6);

// battle start
let st = R.freshBattle({ load: [{ k: "imm", v: "dazed", share: true }] }, 6, "c1");
eq("fresh core", [st.core, st.resolve, st.released, st.active], [6, 0, false, true]);
eq("fresh keeps load", st.load, [{ k: "imm", v: "dazed", share: true }]);

// tick before any release does nothing (mk-tick)
eq("no regen before release", R.tick(st, 6).gained, 0);

// spend: Core first (mk-order)
let r = R.spend(st, 2);
eq("spend 2 core", [r.core, r.resolve, r.state.core, r.state.released], [2, 0, 4, true]);
st = r.state;
r = R.tick(st, 6); eq("tick +2 capped by total (mk-cap): 4 core + 0 → +2", [r.gained, r.state.resolve, r.newPair], [2, 2, true]);
st = r.state;
r = R.tick(st, 6); eq("full: no gain", r.gained, 0);
r = R.spend(st, 5); eq("spend 5: 4 core + 1 resolve", [r.core, r.resolve, r.state.resolve], [4, 1, 1]);
eq("over-spend refused", R.spend(st, 7).ok, false);
eq("spendKinds", R.spendKinds(st, 5), "ccccr");

// Clarity
const cl = { ...st, core: 0, resolve: 5, load: R.normalizeLoad([{ k: "res", v: "fire" }, { k: "imm", v: "dazed", share: true }, { k: "pierce", v: "ice", share: true }, { k: "res", v: "ice" }]) };
eq("normalize: one per kind", cl.load.map((p) => p.k), ["res", "imm", "pierce"]);
eq("lit = min(SL, pairs)", R.litPicks(cl, 3).map((p) => p.k), ["res", "imm"]);
eq("lit SL1", R.litPicks(cl, 1).length, 1);
eq("shared: share ticks among lit, ≤ Resonant SL", R.sharedPicks(cl, 3, 1).map((p) => p.k), ["imm"]);
eq("no resonant → none shared", R.sharedPicks(cl, 3, 0), []);
eq("bad values dropped", R.normalizeLoad([{ k: "imm", v: "fire" }, { k: "res", v: "lava" }]), []);

// Crystal Clear / full string
eq("crystal needs resolve = limit", [R.crystalOn({ active: true, resolve: 5 }, 6), R.crystalOn({ active: true, resolve: 6 }, 6)], [false, true]);
eq("full string any kind", [R.fullString({ active: true, core: 2, resolve: 4 }, 6), R.fullString({ active: true, core: 2, resolve: 3 }, 6)], [true, false]);

// numbers
eq("renewal per bead", [R.renewalPerBead(5), R.renewalPerBead(20), R.renewalPerBead(40)], [10, 12, 15]);
eq("shot per bead", [R.shotPerBead(1), R.shotPerBead(2)], [4, 8]);
eq("fortress per bead", R.fortressPerBead(3), 6);

// splits
const ok = R.checkSplit([{ tokenUuid: "a", hp: 2, mp: 1 }, { tokenUuid: "b", hp: 0, mp: 0 }, { tokenUuid: "c", hp: 1 }], { avail: 4, mp: 20 });
eq("split cleans empties", [ok.ok, ok.split.length, ok.beads, ok.mp], [true, 2, 4, 8]);
eq("split over beads", R.checkSplit([{ tokenUuid: "a", hp: 5 }], { avail: 4 }).ok, false);
eq("split over MP", R.checkSplit([{ tokenUuid: "a", hp: 3 }], { avail: 4, mp: 5 }).ok, false);
eq("split > 3 targets", R.checkSplit([1, 2, 3, 4].map((i) => ({ tokenUuid: "t" + i, hp: 1 })), { avail: 6 }).ok, false);
eq("split not allowed", R.checkSplit([{ tokenUuid: "x", n: 1 }], { avail: 6, allowed: ["a"], kind: "n" }).ok, false);
eq("fortress n split", R.checkSplit([{ tokenUuid: "a", n: 2 }], { avail: 6, kind: "n" }).split, [{ tokenUuid: "a", n: 2 }]);

// Spirit Shot: one roll, two defenses
eq("shot hits vs def/mdef", R.shotHits({ total: 12, def: 10, mdef: 14 }), { hpHit: true, mpHit: false });
eq("shot crit", R.shotHits({ total: 2, isCrit: true, def: 10, mdef: 14 }), { hpHit: true, mpHit: true });
eq("shot fumble", R.shotHits({ total: 20, isFumble: true, def: 10, mdef: 14 }), { hpHit: false, mpHit: false });

// benefit AEs
eq("imm change", R.benefitChanges({ k: "imm", v: "dazed" })[0].key, "condition_dazed");
eq("res change", R.benefitChanges({ k: "res", v: "fire" })[0].key, "affinity_6");
eq("pierce change", R.benefitChanges({ k: "pierce", v: "ice" })[0].value, "ignore_resistance@ice");
eq("ae name", R.benefitAeName({ k: "res", v: "fire" }), "Clarity (Fire Resistance)");

console.log(`monk-rules: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
