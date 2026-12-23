// node scripts/time-system/field-core.test.mjs — field monster brain, no Foundry.
import * as F from "./field-core.js";

let pass = 0, fail = 0;
const ok = (label, cond, info = "") => { cond ? pass++ : fail++; console.log(`${cond ? "  ok  " : "FAIL  "}${label}${cond ? "" : `  ${info}`}`); };
const G = 100; // px per square
const mk = (pattern, extra = {}) => ({ pattern, state: "idle", home: { x: 0, y: 0 }, pos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, t: 0, ...extra });

// Run a chase: party starts `gap` squares away and runs straight away at `pSpeed` sq/s.
function sim(m, { gap = 3, pSpeed = 4.8, ms = 6000, terr = 999, losUntil = Infinity, flee = false, dt = 0.05 } = {}) {
  let p = { x: gap * G, y: 0 }; let now = 0; let caught = null; const log = [];
  for (; now <= ms; now += dt * 1000) {
    p = { x: p.x + pSpeed * G * dt, y: 0 };
    const terrOk = Math.hypot(p.x - m.home.x, p.y - m.home.y) <= terr * G;
    const see = F.canSee({ mPos: m.pos, facing: m.facing, pPos: p, radiusPx: 6 * G, los: now < losUntil });
    const wish = F.think(m, { now, pPos: p, see: see || (m.state === "chase" && now < losUntil), partyInTerritory: terrOk, flee, dt, rng: () => 0.5 }, G);
    const a = F.advance(m.pos, wish.goal, wish.speedSq, dt, G);
    m.blocked = false; m.pos = a.pos; if (a.facing) m.facing = a.facing;
    log.push(m.state);
    if (Math.hypot(p.x - m.pos.x, p.y - m.pos.y) < 0.6 * G) { caught = now; break; }
  }
  return { caught, log, m };
}

// thresholds (Oni's five-level rule)
ok("flee: party avg 6 vs group 1", F.shouldFlee(6, 1));
ok("flee: party avg 5.9 vs group 1 does not", !F.shouldFlee(5.9, 1));
ok("flee: party 9 vs group 5 does not (margin 5)", !F.shouldFlee(9, 5));
ok("average level ignores blanks", F.averageLevel([5, 7, "", 0]) === 6);

// stalker: faster than the party's run inside its territory
{ const r = sim(mk("stalker"), { gap: 3, pSpeed: 4.8 }); ok("stalker catches a running party in the open (~5 s)", r.caught !== null && r.caught < 6500, `caught ${r.caught}`); }
{ const r = sim(mk("stalker"), { gap: 3, pSpeed: 4.8, terr: 7 }); ok("stalker gives up at its territory edge", r.caught === null && r.log.includes("giveup"), r.log.at(-1)); }
{ const r = sim(mk("stalker"), { gap: 4, pSpeed: 4.8, losUntil: 1200 }); ok("stalker gives up when sight is broken", r.caught === null && r.log.includes("giveup")); }
{ const m = mk("stalker"); const r = sim(m, { gap: 3, pSpeed: 0, ms: 500 }); ok("notice telegraph: no movement during '!'", r.log.slice(0, 5).every((s) => s === "notice") && Math.abs(m.pos.x) < 30, JSON.stringify(m.pos)); }

// charger: wind-up, dash past where you were, recover
{
  const m = mk("charger"); const r = sim(m, { gap: 5, pSpeed: 0, ms: 3000 });
  ok("charger reaches a standing party (wind-up then dash)", r.caught !== null);
  const m2 = mk("charger"); const states = []; let now = 0; const p = { x: 4 * G, y: 0 };
  m2.state = "chase"; m2.t = 0; m2.lastSeen = 0;
  let dashed = 0, maxX = 0;
  for (; now < 4000; now += 50) {
    const w = F.think(m2, { now, pPos: now > 700 ? { x: 4 * G, y: 3 * G } : p, see: true, partyInTerritory: true, dt: 0.05 }, G); // party sidesteps after the wind-up starts
    if (w.dash) dashed++; states.push(m2.charge?.phase ?? "walk");
    const a = F.advance(m2.pos, w.goal, w.speedSq, 0.05, G); m2.pos = a.pos; maxX = Math.max(maxX, m2.pos.x);
  }
  ok("charger dashes to where the party WAS (sidestep dodges it)", dashed > 0 && maxX > 4 * G + 100, `maxX ${maxX}`);
  ok("charger recovers after the dash", states.includes("recover"));
}

// hopper: hops with rests
{ const m = mk("hopper"); m.state = "chase"; m.lastSeen = 0; const ph = []; for (let now = 0; now < 3000; now += 50) { const w = F.think(m, { now, pPos: { x: 20 * G, y: 0 }, see: true, partyInTerritory: true }, G); ph.push(m.hop.phase); const a = F.advance(m.pos, w.goal, w.speedSq, 0.05, G); m.pos = a.pos; }
  const hops = ph.filter((p, i) => p === "hop" && ph[i - 1] !== "hop").length; ok("hopper alternates hop / rest", hops >= 3 && ph.includes("rest"), `hops ${hops}`); }

// patroller: follows its route, chases only what its cone sees
{
  const m = mk("patroller", { route: [{ x: 0, y: 0 }, { x: 5 * G, y: 0 }, { x: 5 * G, y: 5 * G }] });
  let w = F.think(m, { now: 0, pPos: { x: 50 * G, y: 0 }, see: false, partyInTerritory: true, dt: 0.5 }, G);
  ok("patroller walks the route when it sees nobody", m.state === "patrol" && w.goal && w.speedSq === F.TUNE.patroller.walk);
  ok("cone: party behind is unseen", !F.canSee({ mPos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, pPos: { x: -2 * G, y: 0 }, radiusPx: 6 * G, coneDeg: 100 }));
  ok("cone: party ahead is seen", F.canSee({ mPos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, pPos: { x: 2 * G, y: 0.5 * G }, radiusPx: 6 * G, coneDeg: 100 }));
}

// overlevel flee: runs, slower than the party's run (can be caught)
{ const m = mk("stalker"); const w = F.think(m, { now: 0, pPos: { x: 2 * G, y: 0 }, see: true, partyInTerritory: true, flee: true }, G);
  ok("flee: notices with a sweat drop", w.emote === "Sweat"); F.think(m, { now: 700, pPos: { x: 2 * G, y: 0 }, see: true, partyInTerritory: true, flee: true }, G);
  const w2 = F.think(m, { now: 750, pPos: { x: 2 * G, y: 0 }, see: true, partyInTerritory: true, flee: true }, G);
  ok("flee: moves away from the party", m.state === "flee" && w2.goal.x < m.pos.x && w2.speedSq < 4.8, JSON.stringify(w2)); }

// contact direction (LOCKED rule)
const E = (o) => F.engagementFor({ mPos: { x: 0, y: 0 }, pPos: { x: -50, y: 0 }, mFacing: { x: 1, y: 0 }, partyMove: { x: 1, y: 0 }, ...o });
ok("party touches an unaware monster from behind → party first", E({ mState: "idle" }) === "preemptive");
ok("party walks into a monster's face → normal", E({ mState: "idle", pPos: { x: 50, y: 0 }, partyMove: { x: -1, y: 0 } }) === "normal");
ok("chasing monster catches a fleeing party from behind → ambush", E({ mState: "chase", pPos: { x: 50, y: 0 }, partyMove: { x: 1, y: 0 } }) === "ambush");
ok("chasing monster meets a party turning to face it → normal", E({ mState: "chase", pPos: { x: 50, y: 0 }, partyMove: { x: -1, y: 0 } }) === "normal");
ok("catching a fleeing monster from behind → party first", E({ mState: "flee", pPos: { x: -50, y: 0 } }) === "preemptive");

// groupActive (weather / period gated groups)
{
  const G = F.groupActive;
  ok("no when → always out", G(undefined, { weather: "clear" }) === true);
  ok("rain group out in rain", G({ weather: ["rain", "storm"] }, { weather: "rain", period: "morning" }) === true);
  ok("rain group out in a storm", G({ weather: ["rain", "storm"] }, { weather: "storm" }) === true);
  ok("rain group gone when clear", G({ weather: ["rain", "storm"] }, { weather: "clear" }) === false);
  ok("night-only group gone by day", G({ periods: ["night"] }, { weather: "clear", period: "afternoon" }) === false);
  ok("both keys must match", G({ weather: ["rain"], periods: ["night"] }, { weather: "rain", period: "morning" }) === false);
  ok("fog-only group", G({ fog: true }, { weather: "fog", fog: true }) === true && G({ fog: true }, { weather: "clear", fog: false }) === false);
  ok("no clock yet → gated group stays away", G({ weather: ["rain"] }, null) === false);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
