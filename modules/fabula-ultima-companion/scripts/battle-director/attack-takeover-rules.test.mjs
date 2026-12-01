import { readTakeover, takeNames, planTakeover, weaponLook, multiFromText } from "./attack-takeover-rules.js";
let pass = 0, fail = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.error("FAIL", name, "\n  got ", a, "\n  want", b); } };
const T = (o) => readTakeover(o);
const BONE = T({ slot: "strike", move: "bone", rank: 20, takes: ["dazed", "weak", "mp"], needsHit: true, range: "melee" });
const WARN = T({ slot: "strike", move: "warning", rank: 20, takes: ["shaken", "slow", "mp"], needsHit: true, range: "ranged" });
const BREACH = T({ slot: "strike", move: "breach", rank: 10, takes: ["shield", "armor", "expose"], needsHit: true, needsTake: true, range: "melee" });
const TEMP = T({ slot: "strike", move: "tempest", rank: 30, single: true, range: "melee" });
const STORM = T({ slot: "windup", move: "bladestorm", rank: 20, range: "melee" });
const BARR = T({ slot: "windup", move: "barrage", rank: 20, range: "ranged" });
const CTR = T({ slot: "windup", move: "counter", rank: 10, range: "melee" });
const CROSS = T({ slot: "interrupt", move: "crossfire", rank: 10 });
const M = { targetCount: 1, range: "Melee", anyHit: true }, R = { targetCount: 2, range: "Ranged", anyHit: true };
const c = (id, takeover, o = {}) => ({ id, takeover, ...o });

eq("bad flag", [T(null), T({ slot: "x", move: "a" }), T({ slot: "strike" })], [null, null, null]);
eq("names", takeNames(["a", "b", "c"], [[2], 0, "1", 9, null]), ["c", "a", "b"].concat([]));
eq("nothing", planTakeover([], M), null);
eq("bone", planTakeover([c("b", BONE, { picks: [1], hits: 1 })], M), { mode: "takeover", windup: null, windup2: null, strike: "bone", losers: [], takes: { bone: ["weak"] } });
eq("bone, nothing hit", planTakeover([c("b", BONE, { picks: [1], hits: 0 })], { ...M, anyHit: false }), null);
eq("bladestorm, nothing hit still plays", planTakeover([c("s", STORM)], { ...M, anyHit: false }).windup, "bladestorm");
eq("barrage + warning", planTakeover([c("w", WARN, { picks: [0, 2], hits: 2 }), c("r", BARR)], R), { mode: "takeover", windup: "barrage", windup2: null, strike: "warning", losers: [], takes: { warning: ["shaken", "mp"] } });
eq("breach + bone: list order, not click order", planTakeover([c("b", BONE, { picks: [0], hits: 1 }), c("x", BREACH, { hits: 1 }), c("x", BREACH, { picks: [2], hits: 1 })], M),
  { mode: "takeover", windup: null, windup2: null, strike: "breach", losers: ["bone"], takes: { breach: ["expose"], bone: ["dazed"] } });
eq("breach without a pick (menu declined)", planTakeover([c("x", BREACH, { hits: 1 })], M), null);
eq("breach accepted, no pick recorded (autopilot)", planTakeover([c("x", BREACH, { hits: 1 }), c("x", BREACH, { hits: 1, asked: true })], M).takes, { breach: ["shield"] });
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
console.log(`attack-takeover-rules: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
