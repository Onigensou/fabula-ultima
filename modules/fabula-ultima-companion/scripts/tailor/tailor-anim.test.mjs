// Tailor take router: the plan → the variant game.js reads (target ranges, foes first), rows / turns by position, the dispatch.
//   node modules/fabula-ultima-companion/scripts/tailor/tailor-anim.test.mjs
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const tok = (id, x, disp) => ({ id, center: { x, y: 500 }, document: { uuid: "Tok." + id, disposition: disp, hidden: false } });
const T = { hina: tok("hina", 1200, 1), zarg: tok("zarg", 1300, 1), orc: tok("orc", 400, -1), orcB: tok("orcB", 500, -1) };
for (const t of Object.values(T)) t.document.object = t;
globalThis.fromUuidSync = (u) => Object.values(T).find((t) => t.document.uuid === u)?.document ?? null;
globalThis.canvas = { tokens: { placeables: Object.values(T) } };
globalThis.Hooks = { once() {} };
globalThis.game = { modules: { get: () => null } };
const R = await import("./tailor-anim.js");
const V = (r) => JSON.parse(r.variant);

// a code call: foes first, then the Model, then the puppet; the caster never on its own board
{ const r = R.variantOf({ m: "tl_thread", model: T.zarg, foe: "Tok.orc" }, "Tok.hina"), v = V(r);
  ok("thread targets", JSON.stringify(r.targets) === JSON.stringify(["Tok.orc", "Tok.zarg"]), r.targets);
  ok("thread L", JSON.stringify(v.L) === JSON.stringify({ foes: [0, 1], model: [1, 2], pup: [2, 2] }), JSON.stringify(v.L)); }
{ const r = R.variantOf({ m: "tl_mark", model: "Tok.hina", foes: ["Tok.orc"] }, "Tok.hina"), v = V(r);
  ok("mark on the Tailor herself: model empty", JSON.stringify(v.L.model) === "[1,1]" && r.targets.length === 1); }
{ const r = R.variantOf({ m: "tl_measure", model: "Tok.zarg" }, "Tok.hina"), v = V(r);
  ok("measure faces the foes (left)", v.dir === -1, v.dir); }
{ const r = R.variantOf({ m: "tl_marionette", ip: 5, puppet: "Tok.zarg", img: "a.png" }, "Tok.hina"), v = V(r);
  ok("marionette cfg + puppet", v.cfg.ip === 5 && JSON.stringify(v.L.pup) === "[0,1]" && v.img === "a.png"); }
{ const v = V(R.variantOf({ m: "tl_spindle", model: "Tok.zarg", copies: 2, cols: ["#ff0000", "nope", "0, 255, 0"] }, "Tok.hina"));
  ok("spindle cols", JSON.stringify(v.cols) === JSON.stringify(["255,0,0", "-", "0,255,0"]) && v.cfg.copies === 2, JSON.stringify(v.cols)); }
ok("unknown take", R.variantOf({ m: "zz" }) === null && R.normPlan("tl_nope") === null);
ok("bare take", R.normPlan("tl_downsize").m === "tl_downsize" && R.normPlan("tl_rider:x").m === "tl_rider");
// a built plan passed back through a play_animation call keeps its ranges and leaves the play's targets alone
{ const built = R.variantOf({ m: "tl_thread", model: "Tok.zarg", foe: "Tok.orc" }, "Tok.hina");
  const again = R.variantOf(built.variant, null);
  ok("round trip keeps L", again.targets === null && JSON.stringify(V(again).L) === JSON.stringify(V(built).L)); }
// rows / turns: no lists, targets by position (no targetTokenUuids), the turn's partial plan merged
{ const s = await R.soloSpec({ family: "tlr", move: "tl_downsize", turn: "tl_downsize" }, "tl_downsize", { attacker: { tokenUuid: "Tok.hina" }, targets: [{ tokenUuid: "Tok.orc" }], tailorAnim: { cfg: { steps: 1 } } });
  ok("turn: script", typeof s.script === "string" && s.script.length > 1000);
  ok("turn: positional", !("targetTokenUuids" in s) && !V(s).L && V(s).cfg.steps === 1, s.variant); }
{ const s = await R.soloSpec({ family: "tlr", move: "tl_measure", turn: "tl_measure" }, "tl_measure", { attacker: { tokenUuid: "Tok.hina" }, targets: [{ tokenUuid: "Tok.zarg" }] });
  ok("turn measure: facing", V(s).dir === -1, s.variant); }
{ const s = await R.soloSpec({ family: "tlr", move: "tl_bondpay" }, '{"m":"tl_spindle","copies":3}', null);
  ok("row JSON plan", V(s).m === "tl_spindle" && V(s).cfg.copies === 3); }
ok("row unknown", (await R.soloSpec({ family: "tlr", move: "zz" }, null, null)) === null);
ok("skill names", R.SKILL_OF_TAKE.tl_thread === "Shared Attribution" && R.SKILL_OF_TAKE.tl_bondpay === "Our Bond Is Unbreakable");
console.log(`tailor-anim: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
