import { readTakeover, takeNames, planTakeover, weaponLook, multiFromText } from "./attack-takeover-rules.js";
let pass = 0, fail = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.error("FAIL", name, "\n  got ", a, "\n  want", b); } };
const T = (o) => readTakeover(o);
const BONE = T({ slot: "strike", move: "bone", rank: 20, takes: ["dazed", "weak", "mp"], refs: ["bc_dazed", "bc_weak", "bc_mp"], needsHit: true, range: "melee" });
const WARN = T({ slot: "strike", move: "warning", rank: 20, takes: ["shaken", "slow", "mp"], needsHit: true, range: "ranged" });
const BREACH = T({ slot: "strike", move: "breach", rank: 10, takes: ["shield", "armor", "expose"], refs: ["br_shield", "br_armor", "br_expose"], fallback: "expose", needsHit: true, needsTake: true, range: "melee" });
const TEMP = T({ slot: "strike", move: "tempest", rank: 30, single: true, range: "melee" });
const STORM = T({ slot: "windup", move: "bladestorm", rank: 20, range: "melee" });
const BARR = T({ slot: "windup", move: "barrage", rank: 20, range: "ranged" });
const CTR = T({ slot: "windup", move: "counter", rank: 10, range: "melee" });
const CROSS = T({ slot: "interrupt", move: "crossfire", rank: 10 });
const M = { targetCount: 1, range: "Melee", anyHit: true }, R = { targetCount: 2, range: "Ranged", anyHit: true };
const c = (id, takeover, o = {}) => { const p = o.picks?.map((x) => takeover.takes[x] ?? null).filter(Boolean); return { id, takeover, ...o, ...(p ? { names: p, picks: ["x"] } : {}) }; };

eq("bad flag", [T(null), T({ slot: "x", move: "a" }), T({ slot: "strike" })], [null, null, null]);
const TBL = { 0: { effect_kind: "open_action_menu", effect_label: "br_menu", menu_option_refs: "br_shield, br_armor, br_expose" }, 1: { effect_kind: "hide_item", effect_label: "br_shield", menu_label: "Destroy a shield" },
  2: { effect_kind: "hide_item", effect_label: "br_armor", menu_label: "Destroy armor" }, 3: { effect_kind: "apply_ae", effect_label: "br_expose", menu_label: "Expose" }, 4: { $deleted: true, effect_label: "br_expose", menu_label: "Old" } };
eq("names by label", [takeNames(BREACH, TBL, ["Expose"]), takeNames(BREACH, TBL, [["destroy armor "], "Expose"]), takeNames(BREACH, TBL, ["__declined__"]), takeNames(BREACH, TBL, null)], [["expose"], ["armor", "expose"], [], []]);
eq("names by menu_option_labels", takeNames(BREACH, { ...TBL, 0: { ...TBL[0], menu_option_labels: "A | B | C" } }, ["b"]), ["armor"]);
eq("nothing", planTakeover([], M), null);
eq("bone", planTakeover([c("b", BONE, { picks: [1], hits: 1 })], M), { mode: "takeover", windup: null, windup2: null, strike: "bone", losers: [], takes: { bone: ["weak"] } });
eq("bone, nothing hit", planTakeover([c("b", BONE, { picks: [1], hits: 0 })], { ...M, anyHit: false }), null);
eq("bladestorm, nothing hit still plays", planTakeover([c("s", STORM)], { ...M, anyHit: false }).windup, "bladestorm");
eq("barrage + warning", planTakeover([c("w", WARN, { picks: [0, 2], hits: 2 }), c("r", BARR)], R), { mode: "takeover", windup: "barrage", windup2: null, strike: "warning", losers: [], takes: { warning: ["shaken", "mp"] } });
eq("breach + bone: list order, not click order", planTakeover([c("b", BONE, { picks: [0], hits: 1 }), c("x", BREACH, { hits: 1 }), c("x", BREACH, { picks: [2], hits: 1 })], M),
  { mode: "takeover", windup: null, windup2: null, strike: "breach", losers: ["bone"], takes: { breach: ["expose"], bone: ["dazed"] } });
eq("breach without a pick (menu declined)", planTakeover([c("x", BREACH, { hits: 1 })], M), null);
eq("breach accepted, no pick recorded (autopilot)", planTakeover([c("x", BREACH, { hits: 1 }), c("x", BREACH, { hits: 1, asked: true })], M).takes, { breach: ["expose"] });
eq("breach declined in its menu", planTakeover([{ id: "x", takeover: BREACH, hits: 1, asked: true, names: [], picks: ["__declined__"] }], M), null);
eq("tempest + bone", [planTakeover([c("t", TEMP), c("b", BONE, { picks: [0], hits: 1 })], M)].map((p) => [p.strike, p.losers])[0], ["bone", ["tempest"]]);
eq("tempest on two", planTakeover([c("t", TEMP)], { ...M, targetCount: 2 }), null);
eq("tempest missing still plays", planTakeover([c("t", TEMP)], { ...M, anyHit: false }).strike, "tempest");
eq("counter + bladestorm", (({ windup, windup2, strike }) => [windup, windup2, strike])(planTakeover([c("s", STORM), c("k", CTR)], { ...M, targetCount: 2 })), ["counter", "bladestorm", null]);
eq("crossfire takes the whole attack", planTakeover([c("f", CROSS, { reactorTokenUuid: "T.1" }), c("w", WARN, { picks: [0], hits: 1 })], R), { mode: "interrupt", move: "crossfire", reactorTokenUuid: "T.1" });
eq("chain keeps its own", planTakeover([c("b", BONE, { picks: [0], hits: 1 })], { ...M, chain: true }), { mode: "impact" });
eq("cinematic keeps its own", planTakeover([c("s", STORM)], { ...M, ownCinematic: true }), { mode: "impact" });
eq("melee move on a ranged attack", planTakeover([c("b", BONE, { picks: [0], hits: 1 })], R), null);
eq("look", weaponLook({ clip: "008_slash_fire", scale: 1, tint: null, category: "Sword", motion: "melee", sfx: { hit: "slash", element: "fire" } }),
  { clip: "008_slash_fire", scale: 1, tint: "", hit: "wslash", el: "fire", heavy: false, thrust: false, cut: true, bow: false, thrown: false, shot: "wswing", swing: "wswing" });
eq("multi", ["One Enemy", "Up to two creatures", "Up to 5 creatures", "", "Up to (1 + 2) creatures"].map((t) => multiFromText(t, () => 3)), [1, 2, 5, 1, 3]);
// wave 2: Heartbreaker (strike, rank 25: after Breach / Bone Crusher, before Tempest Strike); Fleeting Moment takes Counterattack's place
const HEART = T({ slot: "strike", move: "heartbreaker", rank: 25, range: "melee", single: true, needsHit: true });
const FLEET = T({ slot: "windup", move: "fleeting", rank: 5, range: "melee", replaces: ["counter"] });
eq("heartbreaker beats tempest", (({ strike, losers }) => [strike, losers])(planTakeover([c("t", TEMP), c("h", HEART, { hits: 1 })], M)), ["heartbreaker", ["tempest"]]);
eq("bone beats heartbreaker", (({ strike, losers }) => [strike, losers])(planTakeover([c("h", HEART, { hits: 1 }), c("b", BONE, { picks: [0], hits: 1 })], M)), ["bone", ["heartbreaker"]]);
eq("heartbreaker on a miss", planTakeover([c("h", HEART, { hits: 0 })], { ...M, anyHit: false }), null);
eq("fleeting takes counter's place", (({ windup, windup2, strike }) => [windup, windup2, strike])(planTakeover([c("k", CTR), c("f", FLEET)], M)), ["fleeting", null, null]);
eq("fleeting + bone", (({ windup, strike }) => [windup, strike])(planTakeover([c("k", CTR), c("f", FLEET), c("b", BONE, { picks: [0], hits: 1 })], M)), ["fleeting", "bone"]);
eq("counter alone unchanged", planTakeover([c("k", CTR)], M).windup, "counter");
console.log(`attack-takeover-rules: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
