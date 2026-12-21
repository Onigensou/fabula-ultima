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
eq("fresh clears the Clarity picks (chosen in battle, 12-22)", st.load, []);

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
// the player picks which beads go (spend panel, user 12-22)
r = R.spend(st, 2, { core: 0, resolve: 2 }); eq("pick 2 resolve: core kept", [r.core, r.resolve, r.state.core, r.state.resolve], [0, 2, 4, 0]);
r = R.spend(st, 3, { core: 2, resolve: 1 }); eq("pick 2 core + 1 resolve", [r.core, r.resolve, r.state.core, r.state.resolve], [2, 1, 2, 1]);
eq("pick more resolve than held refused", R.spend(st, 3, { core: 0, resolve: 3 }).ok, false);
eq("pick count must match n", R.spend(st, 2, { core: 1, resolve: 0 }).ok, false);
eq("spendKinds with pick", R.spendKinds(st, 3, { core: 1, resolve: 2 }), "crr");

// Clarity
const cl = { ...st, core: 0, resolve: 5, load: R.normalizeLoad([{ k: "res", v: "fire" }, { k: "imm", v: "dazed", share: true }, { k: "pierce", v: "ice", share: true }, { k: "res", v: "ice" }]) };
eq("normalize: one per kind", cl.load.map((p) => p.k), ["res", "imm", "pierce"]);
eq("lit = min(SL, pairs)", R.litPicks(cl, 3).map((p) => p.k), ["res", "imm"]);
eq("lit SL1", R.litPicks(cl, 1).length, 1);
eq("shared: share ticks among lit, ≤ Resonant SL", R.sharedPicks(cl, 3, 1).map((p) => p.k), ["imm"]);
eq("no resonant → none shared", R.sharedPicks(cl, 3, 0), []);
eq("bad values dropped", R.normalizeLoad([{ k: "imm", v: "fire" }, { k: "res", v: "lava" }]), []);

// Clarity chosen when a pair forms (user 12-22)
let pc = R.freshBattle({}, 4, "c2");
eq("no pair → no slot", R.openSlots(pc, 3), 0);
eq("pick refused without a pair", R.pickBenefit(pc, 3, "imm", "dazed").error, "no-pair");
pc = { ...pc, core: 0, resolve: 2, released: true };
eq("one pair → one slot", R.openSlots(pc, 3), 1);
let pk = R.pickBenefit(pc, 3, "res", "fire");
eq("pick ok", [pk.ok, pk.state.load], [true, [{ k: "res", v: "fire", share: false }]]);
pc = pk.state;
eq("slot filled", R.openSlots(pc, 3), 0);
eq("free kinds", R.freeKinds(pc), ["imm", "pierce"]);
eq("bad value refused", R.pickBenefit({ ...pc, resolve: 4 }, 3, "imm", "fire").error, "bad-pick");
eq("same kind refused", R.pickBenefit({ ...pc, resolve: 4 }, 3, "res", "ice").error, "same-kind");
pc = { ...pc, resolve: 4 };
pc = R.pickBenefit(pc, 3, "imm", "slow").state;
eq("two picks lit", R.litPicks(pc, 3).map((p) => p.k), ["res", "imm"]);
eq("SL caps the slots", R.openSlots({ ...pc, resolve: 6 }, 2), 0);
eq("share open (Resonant 1)", R.shareOpen(pc, 3, 1), true);
pc = R.shareNewest(pc, 3, 1).state;
eq("newest shared", pc.load.map((p) => p.share), [false, true]);
eq("share cap reached", R.shareOpen(pc, 3, 1), false);
{
  const base = { ...pc, load: pc.load.map((p) => ({ k: p.k, v: p.v, share: false })) };
  const st = R.shareNewest(base, 3, 2, ["A", "B", "A", "C", "D"]).state;
  eq("share keeps the chosen allies (no repeats, max 3)", st.load[1].to, ["A", "B", "C"]);
  eq("share without a list has no to", "to" in R.shareNewest(base, 3, 2).state.load[1], false);
  eq("readState keeps to", R.readState(st).load[1].to, ["A", "B", "C"]);
  eq("unshared pick drops a stray to", "to" in R.normalizeLoad([{ k: "res", v: "fire", share: false, to: ["A"] }])[0], false);
}
const sp = R.spend(pc, 1);
eq("losing a pair drops the newest pick (LIFO)", sp.state.load, [{ k: "res", v: "fire", share: false }]);
eq("spend that keeps pairs keeps picks", R.spend({ ...pc, core: 2 }, 2).state.load.length, 2);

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
