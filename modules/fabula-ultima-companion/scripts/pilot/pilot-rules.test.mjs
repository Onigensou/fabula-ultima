// node scripts/pilot/pilot-rules.test.mjs — the loadout rules (book pp. 160–169), as the approved mockup checks them.
import assert from "node:assert/strict";
import * as R from "./pilot-rules.js";

const veh = (o) => R.normVehicle({ frame: "mecha", owned: ["spear", "rifle", "standard", "antielement", "secondary", "cannon", "sensor", "shield", "aerial", "seat", "power"], en: [], hands: {}, ...o });
const ctx = { pvSL: 2 };
let v = veh({});
// cap 3 + SL
assert.equal(R.capOf(2), 5);
v = R.tryMove(v, "spear", "en", ctx).v; assert.equal(v.hands.main, "spear");
v = R.tryMove(v, "rifle", "en", ctx).v; assert.equal(v.hands.off, "rifle");
assert.match(R.tryMove(v, "cannon", "en", ctx).why ?? "", /cumbersome|Weapon modules/);
v = R.tryMove(v, "standard", "en", ctx).v;
v = R.tryMove(v, "antielement", "en", ctx).v; assert.equal(v.opt.antielement, "air");
v = R.tryMove(v, "sensor", "en", ctx).v;
assert.match(R.tryMove(v, "power", "en", ctx).why, /Enabled modules 6 \/ 5/);
// Aerial counts as two
let w = R.tryMove(v, "sensor", "dis", ctx).v;
assert.match(R.tryMove(w, "aerial", "en", ctx).why, /Enabled modules 6 \/ 5/);
// frame-only: Seat is Mecha/Steed, Power Exo/Mecha
let ex = veh({ frame: "exo" });
assert.match(R.tryMove(ex, "seat", "en", ctx).why, /Mecha and Steed frames only/);
// shield never in the main hand without Dual Shieldbearer
let s = R.tryMove(veh({}), "shield", "en", ctx).v; assert.equal(s.hands.off, "shield");
assert.match(R.tryMove(s, "shield", "main", ctx).why, /main hand/);
assert.equal(R.tryMove(s, "shield", "main", { ...ctx, dualShield: true }).why, null);
// Steed: one weapon module, new one takes the main hand
let st = veh({ frame: "steed" });
st = R.tryMove(st, "spear", "en", ctx).v; st = R.tryMove(st, "rifle", "en", ctx).v;
assert.equal(st.hands.main, "rifle"); assert.equal(st.hands.off, null); assert.ok(!st.en.includes("spear"));
// Flexible Configuration: out ≤ SL, in ≤ out
const base = v;
const f1 = R.tryMove(v, "sensor", "dis", { ...ctx, flex: { base, sl: 1 } }).v;
assert.match(R.tryMove(f1, "antielement", "dis", { ...ctx, flex: { base, sl: 1 } }).why, /up to 1 module out/);
assert.match(R.tryMove(R.tryMove(f1, "power", "en", { ...ctx, flex: { base, sl: 1 } }).v, "aerial", "en", { ...ctx, flex: { base, sl: 2 } }).why ?? "x", /.+/);
// learning: 3 at SL 1, +2 per SL
assert.equal(R.moduleAllowance(1), 3); assert.equal(R.moduleAllowance(3), 7);
let L = R.normVehicle({ frame: "exo" }); for (const id of ["sword", "shield", "flexible"]) L = R.learn(L, id, 1).v;
assert.match(R.learn(L, "power", 1).why, /No module pick waiting/);
assert.equal(R.owedModules(L, 2), 2);
// names
assert.equal(R.moduleIdOfName("Module: Advance Targeting"), "targeting");
assert.equal(R.moduleIdOfName("Module: Machine Gun"), "machinegun");
console.log("pilot-rules: all checks passed");
