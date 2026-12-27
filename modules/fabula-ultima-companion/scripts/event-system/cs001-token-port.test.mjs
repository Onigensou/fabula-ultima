// Tests for the CS001 opening port, token side: Set Token's Trip, Jolt and Slam
// (the plain timing helpers and what the GM sends and waits), token names from
// variables ({var:Dodge 1}) in Set Token, Set Facing, Move Token and Jump To,
// "@Token dx dy" points, Spread Party's walking Gather back, and Name Input for
// one party member (who types, whose name is taken, the rename). No game required.
// What this cannot check: anything drawn (the sprite copies, dust, flash, clips),
// sounds, or a socket between two clients; those are sandbox checks.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
let pass = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (ok) pass++; else fail++;
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const J = JSON.stringify;

// ---------------------------------------------------------------------------
// Stand-ins
// ---------------------------------------------------------------------------
const registered = new Map();
const runs = [];
const waits = [];
const requestHandlers = new Map();
globalThis.window = globalThis;
console.debug = () => {};
const warnings = [];
console.warn = (...a) => warnings.push(a.join(" "));
globalThis.Hooks = { on: () => 0, once: (name, fn) => { if (name === "ready") fn(); return 0; }, off: () => 0 };
globalThis.ui = { notifications: { warn: () => {}, error: () => {}, info: () => {} } };

const VARS = { "Dodge 1": "Hina", "Dodge 2": "Zarg", "Board 1": "Carriage" };
const textVars = new Map();
let partyMembers = [];
const gameStateStub = {
  getVariableText: (n) => (textVars.has(n) ? textVars.get(n) : (VARS[n] ?? "")),
  setVariableText: async (n, v) => { textVars.set(n, v); return v; },
  partyMembers: () => partyMembers,
  partyActor: () => ({ name: "Rookies Party", update: async () => {} })
};
const pending = new Map();
let flowAbort = null;
window.oni = { EventSystem: {
  EventRegistry: { register: (d) => registered.set(d.type, d) },
  Client: {
    register: () => {}, run: (sourceId, kind, data) => runs.push({ kind, data }),
    addCleanup: () => {}, removeCleanup: () => {}, setMarker: () => {}
  },
  Flow: {
    wait: async (id, ms) => { waits.push(ms); return true; },
    hold: () => {}, release: () => {},
    onAbort: (id, fn) => { flowAbort = fn; return () => { flowAbort = null; }; },
    onRequest: (name, fn) => requestHandlers.set(name, fn),
    isUserInteractor: async (userId) => userId === "gm" || userId === "ctrl",
    isLocalUserInteractor: () => true
  },
  GameState: gameStateStub
} };
globalThis.__ONI_SPRITE_FACING_RUNTIME__ = { NAMED_DIRECTIONS: { down: { dir: "down", side: null }, up: { dir: "up", side: null } } };

for (const file of ["event-logic.js", "event-rows-token.js", "event-rows-jump.js", "event-rows-story.js"]) {
  vm.runInThisContext(readFileSync(resolve(HERE, file), "utf8"), { filename: file });
}
const RT = window.oni.EventSystem.RowsToken;
const Jump = window.oni.EventSystem.Jump;
const RS = window.oni.EventSystem.RowsStory;
const MODULE_ID = "fabula-ultima-companion";

// A 100 px grid scene. Hina and Zarg are named by their actors (the token
// names differ, as spread copies of renamed actors can).
const updates = [];
const deleted = [];
const docUpdates = [];
function makeScene() {
  const scene = {
    id: "s1",
    grid: { size: 100 },
    dimensions: { sceneRect: { x: 0, y: 0, width: 3000, height: 3000 } },
    tokens: null,
    async updateEmbeddedDocuments(kind, changes, options) {
      updates.push({ changes, options });
      for (const c of changes) {
        const doc = this.tokens.get(c._id);
        for (const [k, v] of Object.entries(c)) if (k !== "_id") doc[k] = v;
      }
    },
    async deleteEmbeddedDocuments(kind, ids) {
      deleted.push(...ids);
      this.tokens.contents = this.tokens.contents.filter(d => !ids.includes(d.id));
    }
  };
  const flags = {};
  const doc = (id, name, x, y, extra = {}) => {
    const d = {
      id, name, x, y, width: 1, height: 1, hidden: false, alpha: 1, actor: null, actorId: null, parent: scene,
      flags: {},
      getFlag(mod, key) { return this.flags?.[mod]?.[key]; },
      async unsetFlag(mod, key) { delete this.flags?.[mod]?.[key]; flags.unset = (flags.unset ?? 0) + 1; },
      async update(change, options) { docUpdates.push({ id: this.id, change, options }); Object.assign(this, change); },
      ...extra
    };
    return d;
  };
  const docs = [
    doc("party", "Party", 1000, 1000),
    doc("hina", "Hina (copy)", 500, 600, { actor: { name: "Hina" }, actorId: "aHina" }),
    doc("zarg", "Zarg", 700, 600, { actor: { name: "Zarg" }, actorId: "aZarg" }),
    doc("car", "Carriage", 800, 1200),
    doc("ghost", "Ghost", 900, 600, { hidden: true })
  ];
  scene.tokens = { contents: docs, get: (id) => scene.tokens.contents.find(d => d.id === id) ?? null };
  scene.flagsLog = flags;
  return scene;
}
let scene = makeScene();
globalThis.game = {
  scenes: { get: (id) => (id === scene.id ? scene : null) },
  users: { contents: [], get: (id) => game.users.contents.find(u => u.id === id) ?? null },
  user: { id: "gm", isGM: true }
};
globalThis.canvas = { get scene() { return scene; } };
const ctx = () => ({ sceneId: scene.id, tokenId: "party", tileId: "tile1" });
const reset = () => { scene = makeScene(); updates.length = 0; runs.length = 0; waits.length = 0; deleted.length = 0; docUpdates.length = 0; warnings.length = 0; };

// ---------------------------------------------------------------------------
// Names from variables
// ---------------------------------------------------------------------------
check("names: a {var:} name is filled in", RT.nameWithVars("{var:Dodge 1}") === "Hina");
check("names: a plain name is left as it is", RT.nameWithVars("Roland") === "Roland" && RT.nameWithVars("") === "");
check("names: text around the variable stays", RT.nameWithVars("{var:Dodge 2} Shadow") === "Zarg Shadow");
check("names: an empty variable never matches a token (it reads 0)", RT.nameWithVars("{var:Nobody}") === "0");
{
  reset();
  const setToken = registered.get("setToken");
  const r = await setToken.execute({ name: "{var:Dodge 1}", visibility: "hide", tint: "keep" }, ctx());
  check("Set Token: {var:Dodge 1} finds Hina by her actor's name", r.ok && scene.tokens.get("hina").hidden === true, J(r));
  reset();
  const r2 = await setToken.execute({ name: "Roland, {var:Dodge 2}", visibility: "hide", tint: "keep" }, ctx());
  check("Set Token: a list mixes plain and stored names (the missing one is skipped)", r2.ok && scene.tokens.get("zarg").hidden === true);
  reset();
  const r3 = await setToken.execute({ name: "Zarg", visibility: "hide", tint: "keep" }, ctx());
  check("Set Token: plain names still work", r3.ok && scene.tokens.get("zarg").hidden === true);
}
{
  reset();
  const facing = registered.get("setFacing");
  const r = await facing.execute({ target: "token", name: "{var:Dodge 1}", direction: "down" }, ctx());
  const turn = runs.find(x => x.kind === "token.facing");
  check("Set Facing: turns the stored member", r.ok && turn?.data?.turns?.[0]?.tokenId === "hina", J(turn));
  reset();
  const r2 = await facing.execute({ target: "party", name: "{var:Dodge 2}", direction: "towardToken" }, ctx());
  check("Set Facing: toward a stored member", r2.ok && runs.some(x => x.kind === "token.facing"));
}
check("Jump To: a marker line can be a stored name", Jump.resolvePoint(scene, "{var:Dodge 2}")?.x === 750);

// ---------------------------------------------------------------------------
// "@Token dx dy" points (Move Token and Jump To), read when the row starts
// ---------------------------------------------------------------------------
check("@ line: name and offsets", J(Jump.parseTokenOffset("@Carriage -74 -85")) === J({ name: "Carriage", dx: -74, dy: -85 }));
check("@ line: a comma, signs and spaces in the name", J(Jump.parseTokenOffset("@ ??? Writhing Appendage +10, 20.5")) === J({ name: "??? Writhing Appendage", dx: 10, dy: 20.5 }));
check("@ line: no offsets = its centre", J(Jump.parseTokenOffset("@Carriage")) === J({ name: "Carriage", dx: 0, dy: 0 }));
check("@ line: other lines are not one", Jump.parseTokenOffset("Carriage") === null && Jump.parseTokenOffset("760, 1160") === null && Jump.parseTokenOffset("party:+1,2") === null);
{
  const p = Jump.resolvePoint(scene, "@Carriage -74 -85");   // carriage centre (850, 1250)
  check("Jump To: @Carriage -74 -85 is the carriage's centre moved", p?.x === 776 && p?.y === 1165, J(p));
  check("Jump To: @ a missing token -> null (reported as missing)", Jump.resolvePoint(scene, "@Nobody 1 2") === null);
  check("Jump To: @ a stored name", Jump.resolvePoint(scene, "@{var:Board 1} 0 10")?.y === 1260);
}
check("Move Token waypoints: @ lines carry offsets, the rest is as before",
  J(RS.parseWaypoints("@Carriage -74 45; 760, 1290; Kid Start")) === J([{ mark: "Carriage", dx: -74, dy: 45 }, { x: 760, y: 1290 }, { mark: "Kid Start" }]));
{
  reset();
  const move = registered.get("moveToken");
  const row = { target: "token", name: "{var:Dodge 2}", path: "@Carriage -74 45", speed: 2000, wait: false, dust: "none" };
  move.prepare(row);
  const r = await move.execute(row, ctx());
  const u = docUpdates.find(x => x.id === "zarg");
  // Carriage centre (850, 1250) + (-74, 45) = (776, 1295); Zarg is 100 px square.
  check("Move Token: a stored name walks to @Carriage -74 45 (the token's top-left lands centred there)", r.ok && u?.change?.x === 726 && u?.change?.y === 1245, J(u?.change));
  reset();
  const row2 = { target: "token", name: "{var:Nobody}", path: "760, 1290", speed: 240, wait: false };
  move.prepare(row2);
  const r2 = await move.execute(row2, ctx());
  check("Move Token: a stored name with no token is passed over", r2.ok === false && r2.reason === "noToken");
}

// ---------------------------------------------------------------------------
// Motion: Trip, Jolt, Slam (timings from the CS001 mockup)
// ---------------------------------------------------------------------------
const trip = RT.tripSteps(1000);
check("trip: 850 ms of motion plus the time down", RT.motionMs({ motion: "trip", downMs: 1000 }) === 1850 && RT.motionMs({ motion: "trip", downMs: 1300 }) === 2150);
check("trip: starts upright", J(RT.motionPose(trip, 0)) === J({ r: 0, y: 0, done: false }));
const t120 = RT.motionPose(trip, 120);
check("trip: after 120 ms it leans -0.35 and is 6 px up", near(t120.r, -0.35) && near(t120.y, -6));
const t330 = RT.motionPose(trip, 330);
check("trip: flat on its back (-1.52) at 330 ms", near(t330.r, -1.52) && near(t330.y, 0));
check("trip: the thud bounce peaks 7 px up at 400 ms", near(RT.motionPose(trip, 400).y, -7) && near(RT.motionPose(trip, 400).r, -1.52));
check("trip: still down at 1400 ms", near(RT.motionPose(trip, 1400).r, -1.52));
const up = RT.motionPose(trip, 1690);
check("trip: springs past upright (0.12, 10 px up) at 1690 ms", near(up.r, 0.12) && near(up.y, -10));
check("trip: done at 1850 ms, upright", RT.motionPose(trip, 1850).done && RT.motionPose(trip, 1850).r === 0);
check("trip: its sounds at 0, 330 and 1490 ms", trip.map((s, i) => (s.sound ? i : -1)).filter(i => i >= 0).join() === "0,2,5");
const halfway = RT.motionPose(trip, 120 + 105);   // half of the 210 ms in-out: exactly halfway
check("trip: in-out easing is halfway at half time", near(halfway.r, (-0.35 + -1.52) / 2) && near(halfway.y, -3));

const jolt = RT.joltSteps(1, -1);
check("jolt: 460 ms", RT.motionMs({ motion: "jolt", strength: 1 }) === 460);
const j70 = RT.motionPose(jolt, 70);
check("jolt: bumps 16 px up, rocking 0.045 to its side", near(j70.y, -16) && near(j70.r, -0.045));
check("jolt: back past level (-0.025 the other way) at 240 ms", near(RT.motionPose(jolt, 240).r, 0.025) && near(RT.motionPose(jolt, 240).y, 0));
check("jolt: strength 2 doubles it", near(RT.motionPose(RT.joltSteps(2, 1), 70).y, -32) && near(RT.motionPose(RT.joltSteps(2, 1), 70).r, 0.09));

const wind = RT.slamSteps("wind", -1);
check("slam wind: leans back 0.34 (clockwise for a picture facing left) over 520 ms", near(RT.motionPose(wind, 520).r, 0.34) && RT.motionMs({ motion: "slam", slam: "wind" }) === 520);
check("slam wind: mirrored leans the other way", near(RT.motionPose(RT.slamSteps("wind", 1), 520).r, -0.34));
check("slam wind: strength scales the lean", near(RT.motionPose(RT.slamSteps("wind", -1, 1.5), 520).r, 0.51));
const strike = RT.slamSteps("strike", -1);
check("slam strike: 200 + 260 + 700 ms", RT.motionMs({ motion: "slam", slam: "strike" }) === 1160);
const sHalf = RT.motionPose(strike, 100, { r: 0.34, y: 0 });
check("slam strike: from the held lean, cubic in (1/8 of the way at half time)", near(sHalf.r, 0.34 + (-1.05 - 0.34) * 0.125), String(sHalf.r));
check("slam strike: hits at -1.05 (in front, facing left) at 200 ms", near(RT.motionPose(strike, 200, { r: 0.34, y: 0 }).r, -1.05));
check("slam strike: the impact marks the hit angle when the hold starts", strike[1].impact === -1.05 && strike.filter(s => Number.isFinite(s.impact)).length === 1);
check("slam strike: holds 260 ms, then back to 0 over 700 ms", near(RT.motionPose(strike, 459).r, -1.05) && near(RT.motionPose(strike, 460 + 350).r, -0.525) && RT.motionPose(strike, 1160).done);
check("slam strike: strength does not move where it lands", RT.slamSteps("strike", -1, 3)[0].to.r === -1.05);
const full = RT.slamSteps("full", 1);
check("slam full: 380 + 230 + 260 + 700 ms", RT.motionMs({ motion: "slam", slam: "full" }) === 1570);
check("slam full (mirrored): leans -0.22, hits +1.05", near(RT.motionPose(full, 380).r, -0.22) && near(RT.motionPose(full, 610).r, 1.05) && full[2].impact === 1.05);
const tip = RT.slamTip(100, 500, 200, -1.05);
check("slam tip: feet + the turned height", near(tip.x, 100 + Math.sin(-1.05) * 200) && near(tip.y, 500 - Math.cos(-1.05) * 200) && tip.x < 100);
check("slam: mirror decides the side on each client", RT.motionSteps({ motion: "slam", slam: "full" }, "t", true)[1].to.r === 1.05 && RT.motionSteps({ motion: "slam", slam: "full" }, "t", false)[1].to.r === -1.05);

check("motion: old rows have none", RT.motionOf({ visibility: "show" }) === null && RT.motionOf({ slam: "" }) === null && RT.motionOf({ slam: "bogus" }) === null);
check("motion: the mockup's fields", RT.motionOf({ trip: true }) === "trip" && RT.motionOf({ jolt: true }) === "jolt" && RT.motionOf({ slam: "strike" }) === "slam");
check("motion menu: keys and fields round-trip", ["none", "trip", "jolt", "slamWind", "slamStrike", "slamFull"].every(k => RT.motionKeyOf(RT.motionFields(k)) === k));
const mm = RT.motionMessage({ jolt: true, strength: 1 }, ["a", "b"], (() => { let i = 0; return () => [0.2, 0.8][i++]; })());
check("motion message: a jolt picks each token's side on the GM", J(mm.sides) === J({ a: -1, b: 1 }) && mm.strength === 1);
check("motion message: a trip carries its time down", RT.motionMessage({ trip: true, downMs: 1300 }, ["a"]).downMs === 1300);
check("motion message: a trip with no time down saved uses 1000", RT.motionMessage({ trip: true }, ["a"]).downMs === 1000);
const ms = RT.motionMessage({ slam: "full", slamFx: " fx/slam.webm ", strength: 1 }, ["t"]);
check("motion message: a slam carries its kind and clip", ms.slam === "full" && ms.fx === "fx/slam.webm" && ms.motion === "slam");
check("motion message: nothing for no tokens or no motion", RT.motionMessage({ trip: true }, []) === null && RT.motionMessage({}, ["a"]) === null);
check("media: a trip warms its three sounds, a silent one none", RT.motionMedia({ trip: true }).length === 3 && RT.motionMedia({ trip: true, motionSound: false }).length === 0);
const slamMedia = RT.motionMedia({ slam: "strike", slamFx: "fx/slam.webm" });
check("media: a strike warms the dust clips and its clip; a wind-up nothing", slamMedia.includes("fx/slam.webm") && slamMedia.some(s => /smoke_anim14/.test(s)) && slamMedia.some(s => /dashsmoke_anim05/.test(s)) && RT.motionMedia({ slam: "wind" }).length === 0);
check("media: Jump away ignores a motion", RT.motionMedia({ visibility: "jump", trip: true }).length === 0);

{
  const setToken = registered.get("setToken");
  reset();
  const r = await setToken.execute({ name: "Hina, Ghost", visibility: "keep", tint: "keep", trip: true, downMs: 1000, wait: true }, ctx());
  const sent = runs.find(x => x.kind === RT.KIND_MOTION);
  check("Set Token trip: every client is told, visible tokens only", r.ok && J(sent?.data?.tokenIds) === J(["hina"]) && sent.data.motion === "trip", J(sent?.data));
  check("Set Token trip: the GM waits for the whole fall (about 1850 ms)", waits.length === 1 && waits[0] > 1800 && waits[0] <= 1850, J(waits));
  check("Set Token trip: no token document is written", updates.length === 0);
  reset();
  await setToken.execute({ name: "Carriage", visibility: "keep", tint: "keep", jolt: true, strength: 1, wait: false }, ctx());
  check("Set Token jolt, wait off: sent, not waited", runs.some(x => x.kind === RT.KIND_MOTION && x.data.motion === "jolt") && waits.length === 0);
  reset();
  await setToken.execute({ name: "Zarg", visibility: "keep", tint: "keep", slam: "wind", wait: true }, ctx());
  check("Set Token slam wind: waits until it leans back (520 ms)", waits.length === 1 && waits[0] > 480 && waits[0] <= 520, J(waits));
  reset();
  await setToken.execute({ name: "Zarg", visibility: "hide", tint: "keep", jolt: true, wait: true }, ctx());
  check("Set Token: a motion with a hide does both", runs.some(x => x.kind === RT.KIND_MOTION) && scene.tokens.get("zarg").hidden === true && waits.length === 1);
  reset();
  await setToken.execute({ name: "Zarg", visibility: "jump", tint: "keep", trip: true, wait: false }, ctx());
  check("Set Token: Jump away plays no motion", !runs.some(x => x.kind === RT.KIND_MOTION) && runs.some(x => x.kind === "token.jump"));
  reset();
  const old = await setToken.execute({ name: "Zarg", visibility: "keep", tint: "keep", wait: true }, ctx());
  check("Set Token: an old row with nothing to do is as before (changed 0, no send, no wait)", old.changed === 0 && runs.length === 0 && waits.length === 0);
  check("Set Token: summaries", /trips, down 1300 ms/.test(setToken.summary({ name: "Roland", visibility: "keep", trip: true, downMs: 1300 }))
    && /slam: strikes/.test(setToken.summary({ name: "T", visibility: "keep", slam: "strike" }))
    && !/trip|jolt|slam/.test(setToken.summary({ name: "T", visibility: "show" })));
}

// ---------------------------------------------------------------------------
// Spread Party: Gather back with a walk
// ---------------------------------------------------------------------------
check("gather spot: beside member 1 on the side it comes from, 2 px lower",
  J(RT.gatherSpot({ x: 500, y: 600 }, { x: 300, y: 600 })) === J({ x: 494, y: 602 }) && J(RT.gatherSpot({ x: 500, y: 600 }, { x: 700, y: 650 })) === J({ x: 506, y: 602 }));
function spreadScene() {
  reset();
  const spreadFlag = { [MODULE_ID]: { spreadParty: { party: "party" } } };
  const lead = scene.tokens.get("hina");
  const zarg = scene.tokens.get("zarg");
  lead.flags = structuredClone(spreadFlag);
  zarg.flags = structuredClone(spreadFlag);
  // Member 1 at centre (550, 650); Zarg 30 px to the right of the spot he walks to.
  zarg.x = 530; zarg.y = 600;
  const party = scene.tokens.get("party");
  party.alpha = 0;
  party.flags = { [MODULE_ID]: { spreadPartyHome: { alpha: 1 } } };
  partyMembers = [{ id: "aHina", name: "Hina" }, { id: "aZarg", name: "Zarg" }];
  return { lead, zarg, party };
}
{
  const spread = registered.get("spreadParty");
  const { party } = spreadScene();
  const started = Date.now();
  const r = await spread.execute({ mode: "gather", fadeMs: 50, walkSpeed: 150 }, ctx());
  const took = Date.now() - started;
  const walk = docUpdates.find(x => x.id === "zarg");
  // Zarg's centre (580, 650) walks to (556, 652): 24 px at 150 px/s = 160 ms.
  check("gather walk: the others walk into member 1 (the spot beside it)", walk?.change?.x === 506 && walk?.change?.y === 602, J(walk?.change));
  check("gather walk: at the row's speed, in walk art, no camera pan", walk?.options?.animation?.duration === 161 && walk.options.oniEventMove === true && walk.options.pan === false, J(walk?.options));
  const fade = updates.find(u => u.changes.some(c => c._id === "zarg" && c.alpha === 0));
  check("gather walk: each fades out as it arrives, over the row's fade", fade?.options?.animation?.duration === 50);
  const swap = updates.find(u => u.changes.some(c => c._id === "party"));
  check("gather walk: the party token takes member 1's place, shown in the same update as member 1 goes",
    swap && swap.changes.some(c => c._id === "party" && c.x === 500 && c.y === 600 && c.alpha === 1) && swap.changes.some(c => c._id === "hina" && c.alpha === 0) && swap.options.animate === false, J(swap));
  check("gather walk: the copies are deleted and the home mark cleared", r.ok && r.gathered === 2 && deleted.includes("hina") && deleted.includes("zarg") && party.flags[MODULE_ID].spreadPartyHome === undefined);
  check("gather walk: the party token faces down", runs.some(x => x.kind === "token.facing" && x.data.turns?.[0]?.tokenId === "party" && x.data.turns[0].direction === "down"));
  check("gather walk: the row waits for the walk and the fade", took >= 200, String(took));
}
{
  const spread = registered.get("spreadParty");
  const { party } = spreadScene();
  const r = await spread.execute({ mode: "gather", fadeMs: 0, walkSpeed: 0 }, ctx());
  check("gather, walk 0 (old rows): nobody walks, the party token comes back where it stood",
    r.ok && !docUpdates.some(x => x.id === "zarg") && party.x === 1000 && party.alpha === 1 && deleted.length === 2);
  check("summary: gather with a walk says so", /walk back into member 1 at 150/.test(spread.summary({ mode: "gather", walkSpeed: 150 })) && spread.summary({ mode: "gather" }) === "gather back into the party token");
}

// ---------------------------------------------------------------------------
// Name Input for one party member
// ---------------------------------------------------------------------------
const users = [
  { id: "gm", isGM: true, active: true },
  { id: "u1", isGM: false, active: true, character: { id: "aZarg" } },
  { id: "u2", isGM: false, active: true, character: null },
  { id: "u3", isGM: false, active: false, character: { id: "aMira" } }
];
const hina = { id: "aHina", ownership: { u2: 3, u1: 0 } };
check("typer: the player whose character it is", RS.memberTyperId({ id: "aZarg", ownership: { u2: 3 } }, users, null) === "u1");
check("typer: else an explicit owner", RS.memberTyperId(hina, users, null) === "u2");
check("typer: an offline player is nobody (the GM types)", RS.memberTyperId({ id: "aMira", ownership: {} }, users, null) === null);
check("typer: the shared Spectator rule wins when present", RS.memberTyperId(hina, users, { deciderUserIdForActor: () => "u9" }) === "u9");
check("panel: only the member's player types", RS.mayTypeName({ typerId: "u2" }, { id: "u2" }) === true && RS.mayTypeName({ typerId: "u2" }, { id: "u1" }) === false && RS.mayTypeName({ typerId: "u2" }, { id: "gm", isGM: true }) === false);
check("panel: nobody online -> the GM types", RS.mayTypeName({ typerId: null }, { id: "gm", isGM: true }) === true && RS.mayTypeName({ typerId: null }, { id: "u1" }) === false);
check("panel: the party panel is as before", RS.mayTypeName(null, { id: "u1" }, true) === true && RS.mayTypeName(null, { id: "u1" }, false) === false && RS.mayTypeName(null, { isGM: true }, false) === true);
const interactor = async (id) => id === "ctrl";
check("sender: the member's player is taken", await RS.nameSenderAllowed({ member: true, typerId: "u2" }, "u2", { id: "u2" }, interactor) === true);
check("sender: another player is not", await RS.nameSenderAllowed({ member: true, typerId: "u2" }, "u1", { id: "u1" }, interactor) === false);
check("sender: the GM is (types for them)", await RS.nameSenderAllowed({ member: true, typerId: "u2" }, "gm", { id: "gm", isGM: true }, interactor) === true);
check("sender: the party panel still asks the controller rule", await RS.nameSenderAllowed({ member: false }, "ctrl", { id: "ctrl" }, interactor) === true && await RS.nameSenderAllowed({ member: false }, "u1", { id: "u1" }, interactor) === false);
check("sender: nothing pending", await RS.nameSenderAllowed(undefined, "gm", { isGM: true }, interactor) === false);

{
  reset();
  game.users.contents = users;
  const actorUpdates = [];
  const member2 = {
    id: "aZarg", name: "Zarg", img: "zarg.webp", ownership: {}, prototypeToken: { name: "Zarg" },
    async update(change) { actorUpdates.push(change); this.name = change.name; }
  };
  partyMembers = [{ id: "aHina", name: "Hina", ownership: { u2: 3 } }, member2];
  textVars.clear();
  const nameRow = registered.get("nameInput");
  const row = { type: "nameInput", target: "member", member: 2, prompt: "Your name?", variable: "Member 2 Name", initialFrom: "party", renameParty: false, suffix: "", max: 16 };
  nameRow.prepare(row);
  check("name row: a member row keeps target, member and renames by default", row.target === "member" && row.member === 2 && row.renameMember === true);
  const running = nameRow.execute(row, ctx());
  await new Promise(r => setTimeout(r, 0));
  const open = runs.find(x => x.kind === "story.name.open");
  check("name panel: opens with the character's current name, for its player",
    open?.data?.initial === "Zarg" && open.data.member?.typerId === "u1" && open.data.member.slot === 2 && open.data.member.of === 2 && open.data.member.name === "Zarg", J(open?.data));
  const handler = requestHandlers.get("story.name");
  await handler({ sourceId: "tile1", name: "Sneaky" }, "u2");
  await new Promise(r => setTimeout(r, 0));
  await handler({ sourceId: "tile1", name: "Zargoth" }, "u1");
  const res = await running;
  check("name: another player's answer is ignored, the member's player's is taken", res.ok && res.name === "Zargoth", J(res));
  check("name: stored in the variable", textVars.get("Member 2 Name") === "Zargoth");
  check("name: the character and its prototype token are renamed", J(actorUpdates) === J([{ name: "Zargoth", "prototypeToken.name": "Zargoth" }]));
  const tokRename = updates.find(u => u.changes.some(c => c._id === "zarg" && c.name === "Zargoth"));
  check("name: its token on this scene with the old name is renamed too", !!tokRename);
  check("name: the panel closes", runs.some(x => x.kind === "story.name.close"));

  reset();
  textVars.clear();
  const partyRow = { type: "nameInput" };
  for (const [k, v] of Object.entries(nameRow.defaultData)) if (!(k in partyRow)) partyRow[k] = structuredClone(v);
  delete partyRow.target; delete partyRow.member; delete partyRow.renameMember;   // saved before the fields existed
  nameRow.prepare(partyRow);
  const running2 = nameRow.execute(partyRow, ctx());
  await new Promise(r => setTimeout(r, 0));
  const open2 = runs.find(x => x.kind === "story.name.open");
  check("party row (old data): the party panel, as before", partyRow.target === "party" && open2?.data?.member === null && open2.data.initial === "Rookies", J(open2?.data));
  await handler({ sourceId: "tile1", name: "Nope" }, "u1");
  await handler({ sourceId: "tile1", name: "Wolves" }, "ctrl");
  const res2 = await running2;
  check("party row: only the controller (or GM) answers", res2.name === "Wolves");

  reset();
  partyMembers = [{ id: "aHina", name: "Hina" }];
  const r3 = await nameRow.execute({ ...row, member: 3 }, ctx());
  check("name: no such member -> passed over with a warning", r3.ok === false && r3.reason === "noMember" && !runs.some(x => x.kind === "story.name.open"));
}

// ---------------------------------------------------------------------------
// Freeze frame: the GM's waits skip frozen time (RowsMedia.sceneSleep)
// ---------------------------------------------------------------------------
{
  const sleeps = [];
  let release = null;
  window.oni.EventSystem.RowsMedia = {
    sceneSleep: (id, ms) => { sleeps.push({ id, ms }); return new Promise(r => { release = () => r(true); }); },
    sceneNow: () => 0,
    isFrozen: () => false
  };
  reset();
  const move = registered.get("moveToken");
  const row = { target: "token", name: "Zarg", path: "780, 650", speed: 1000, wait: true, dust: "none" };
  move.prepare(row);
  const going = move.execute(row, ctx());
  await new Promise(r => setTimeout(r, 0));
  // Zarg's centre (750, 650) to (780, 650): 30 px at 1000 px/s = 80 ms (the floor), + 40.
  check("Move Token: each leg waits on the scene clock (frozen time does not count)", sleeps.length === 1 && sleeps[0].id === "tile1" && sleeps[0].ms === 120, J(sleeps));
  release();
  const r = await going;
  check("Move Token: and goes on when the scene clock has run", r.ok === true);

  reset();
  sleeps.length = 0;
  const setToken = registered.get("setToken");
  const p = setToken.execute({ name: "Zarg", visibility: "keep", tint: "keep", jolt: true, wait: true }, ctx());
  await new Promise(r => setTimeout(r, 0));
  check("Set Token motion: the GM's wait is a scene-clock sleep too", sleeps.length === 1 && sleeps[0].ms > 400 && sleeps[0].ms <= 460 && waits.length === 0, J(sleeps));
  release();
  check("Set Token motion: done when it has run", (await p).ok === true);

  reset();
  sleeps.length = 0;
  const p2 = setToken.execute({ name: "Zarg", visibility: "keep", tint: "keep", trip: true, wait: true }, ctx());
  await new Promise(r => setTimeout(r, 0));
  flowAbort?.();
  const ended = await p2;
  check("Set Token motion: the event's end stops the wait", ended.ok === false && ended.reason === "ended", J(ended));
  delete window.oni.EventSystem.RowsMedia;
}

// ---------------------------------------------------------------------------
// Spread Party "Sit down" (CS001 carriage bench): member N on sit spot N, left to right
// ---------------------------------------------------------------------------
{
  reset();
  const spread = registered.get("spreadParty");
  const made = [];
  globalThis.CONST = globalThis.CONST ?? { TOKEN_DISPLAY_MODES: { NONE: 0 } };
  globalThis.foundry = globalThis.foundry ?? {};
  foundry.utils = foundry.utils ?? {};
  foundry.utils.mergeObject = foundry.utils.mergeObject ?? ((a, b) => Object.assign(a, b));
  scene.createEmbeddedDocuments = async (kind, data) => {
    const docs = data.map((d, i) => ({ ...d, id: `copy${i}`, width: 1, height: 1, parent: scene, flags: d.flags ?? {}, getFlag() { return undefined; } }));
    scene.tokens.contents.push(...docs); made.push(...docs); return docs;
  };
  const party = scene.tokens.get("party");
  party.setFlag = async () => {};
  const spotTile = (id, x, hidden = false) => ({ id, hidden, flags: { spot: { pose: "sit", place: { x, y: 600 }, mirror: false, scale: 1 } } });
  scene.tiles = [spotTile("seatB", 800), spotTile("seatA", 300), spotTile("off", 100, true), { id: "rug", hidden: false, flags: {} }];
  window.oni.PoseSpots = {
    spotOf: (doc) => doc.flags?.spot ?? null,
    poseUpdate: (tok, tile, spot) => ({ x: spot.place.x - 50, y: spot.place.y - 50, "flags.fabula-ultima-companion.pose": { spotId: tile.id, pose: spot.pose } })
  };
  const member = (id, name) => ({ id, name, getTokenDocument: async () => ({ toObject: () => ({ name, width: 1, height: 1, texture: { scaleX: 1, scaleY: 1 }, flags: {} }) }) });
  partyMembers = [member("aHina", "Hina"), member("aZarg", "Zarg"), member("aKeren", "Keren")];
  const r = await spread.execute({ mode: "seat", fadeMs: 0 }, ctx());
  const seatUpd = updates.find(u => u.changes.some(c => c["flags.fabula-ultima-companion.pose"]));
  const byId = (id) => seatUpd?.changes.find(c => c._id === id);
  check("seat: the row runs and says it seated them", r.ok === true && r.seated === true && r.spread === 3, J(r));
  check("seat: member 1 takes the leftmost visible sit spot, member 2 the next", byId("copy0")?.["flags.fabula-ultima-companion.pose"]?.spotId === "seatA" && byId("copy1")?.["flags.fabula-ultima-companion.pose"]?.spotId === "seatB");
  check("seat: hidden tiles and tiles without a sit spot are not seats", !seatUpd?.changes.some(c => ["off", "rug"].includes(c["flags.fabula-ultima-companion.pose"]?.spotId)));
  check("seat: a member with no seat left stands beside the party, unposed", !byId("copy2") && made[2] && Number.isFinite(made[2].x));
  check("seat: created at their seats (no walk-out)", made[0].x === 300 - 50 && made[1].x === 800 - 50, J(made.map(m => m.x)));
  check("seat: summary", spread.summary({ mode: "seat" }) === "each member sits on a sit spot, left to right");
  delete window.oni.PoseSpots;
}

// ---------------------------------------------------------------------------
// Spread Party "Come in one by one" and what a cut-off event leaves behind
// ---------------------------------------------------------------------------
{
  const spread = registered.get("spreadParty");
  const FU_FLAG = (o) => o.flags?.[MODULE_ID] ?? {};
  let made = [];
  const setup = () => {
    reset(); made = [];
    scene.createEmbeddedDocuments = async (kind, data) => {
      const docs = data.map((d, i) => ({ ...structuredClone(d), id: `in${i}`, parent: scene, getFlag(m, k) { return this.flags?.[m]?.[k]; },
        async update(change, options) { docUpdates.push({ id: this.id, change, options, alpha: this.alpha }); Object.assign(this, change); } }));
      scene.tokens.contents.push(...docs); made.push(...docs); return docs;
    };
    const party = scene.tokens.get("party");
    party.setFlag = async (m, k, v) => { ((party.flags ??= {})[m] ??= {})[k] = v; };
    const member = (id, name) => ({ id, name, getTokenDocument: async () => ({ toObject: () => ({ name, actorId: id, width: 1, height: 1, texture: { scaleX: 1, scaleY: 1 }, flags: {} }) }) });
    partyMembers = [member("aHina", "Hina"), member("aZarg", "Zarg"), member("aKeren", "Keren")];
    return party;
  };
  const flow = window.oni.EventSystem.Flow;
  let party = setup();
  await spread.execute({ mode: "hide", fadeMs: 0 }, ctx());
  check("come in: the party token is out of sight first", party.alpha === 0 && FU_FLAG(party).spreadPartyHome?.alpha === 1);
  const r = await spread.execute({ mode: "enter", fromX: 1050, fromY: 1850, gapPx: 70, fadeMs: 0, walkSpeed: 170, staggerMs: 650, facing: "up" }, ctx());
  const walks = docUpdates.filter(x => x.id.startsWith("in"));
  check("come in: everybody is made at the door, out of sight", r.ok && r.spread === 3 && walks.length === 3);
  check("come in: they walk to their places side by side around the party token", J(walks.map(w => [w.change.x, w.change.y])) === J([[930, 1000], [1000, 1000], [1070, 1000]]), J(walks.map(w => w.change)));
  check("come in: each is visible before the walk starts (its steps are heard), in walk art, no camera pan", walks.every(w => w.alpha === 1 && w.options.oniEventMove === true && w.options.pan === false && w.options.animation.duration === Math.round(Math.hypot(w.change.x + 50 - 1050, 800) / 170 * 1000)), J(walks.map(w => w.options.animation)));
  check("come in: the next one starts 650 ms after the last", waits.filter(w => w > 550 && w <= 650).length === 2, J(waits));
  check("come in: the party token stays out of sight in the middle", party.alpha === 0 && party.x === 1000);
  check("come in: summary", spread.summary({ mode: "enter", fromX: 790, fromY: 905 }) === "they come in one by one from 790, 905");

  const n = await RT.tidyParty(scene);
  check("cut off: tidying leaves one visible party token and no copies", n === 3 && party.alpha === 1 && FU_FLAG(party).spreadPartyHome === undefined && !scene.tokens.contents.some(t => t.id.startsWith("in")));
  updates.length = 0;
  check("cut off: with nothing out, tidying writes nothing", (await RT.tidyParty(scene)) === 0 && updates.length === 0);

  // The GM presses End while the second member still waits outside.
  party = setup();
  await spread.execute({ mode: "hide", fadeMs: 0 }, ctx());
  const oldWait = flow.wait;
  let ended = false;
  flow.isAborted = () => ended;
  flow.wait = async (id, ms) => { if (ms > 550 && ms <= 650) ended = true; return !ended; };
  await spread.execute({ mode: "enter", fromX: 1050, fromY: 1850, gapPx: 70, fadeMs: 0, walkSpeed: 170, staggerMs: 650, facing: "up" }, ctx());
  check("ended halfway: nobody else comes in", docUpdates.filter(x => x.id.startsWith("in")).length <= 1, String(docUpdates.filter(x => x.id.startsWith("in")).length));
  await RT.tidyParty(scene);
  check("ended halfway: tidied to one visible party token", party.alpha === 1 && !scene.tokens.contents.some(t => t.id.startsWith("in")));
  flow.wait = oldWait; delete flow.isAborted;

  // Made ready behind a fade: out of the picture, and nothing is made again when they come in.
  party = setup();
  scene.dimensions.sceneY = 0; scene.dimensions.sceneHeight = 2000;
  await spread.execute({ mode: "hide", fadeMs: 0, ready: true }, ctx());
  check("ready: the members are made below the map, unseen", made.length === 3 && made.every(m => m.y >= 2300 && m.alpha === 0), J(made.map(m => [m.x, m.y, m.alpha])));
  await spread.execute({ mode: "enter", fromX: 1050, fromY: 1850, gapPx: 70, fadeMs: 0, walkSpeed: 170, staggerMs: 20, facing: "up" }, ctx());
  const doorway = updates.find(u => u.changes.length === 3 && u.changes.every(c => c.x === 1000 && c.y === 1800));
  check("ready: those same tokens are put in the doorway at once and walk in", made.length === 3 && doorway?.options.animate === false && J(made.map(m => m.x)) === J([930, 1000, 1070]) && made.every(m => m.alpha === 1));
  check("ready: the party token is still the one to come back", (await RT.tidyParty(scene)) === 3 && party.alpha === 1);
  party = setup();
  await spread.execute({ mode: "hide", fadeMs: 0, ready: true }, ctx());
  await RT.tidyParty(scene);
  check("ended while they wait outside: they are gone and the party token is back", party.alpha === 1 && !scene.tokens.contents.some(t => t.id.startsWith("in")));

  // Only hidden, nobody out yet.
  party = setup();
  await spread.execute({ mode: "hide", fadeMs: 0 }, ctx());
  await RT.tidyParty(scene);
  check("ended while the party was out of sight: it is back", party.alpha === 1);
}

// ---------------------------------------------------------------------------
// Move Token "Again and again"
// ---------------------------------------------------------------------------
{
  const mv = registered.get("moveToken");
  const cleanups = new Map();
  const Client = window.oni.EventSystem.Client;
  const oldAdd = Client.addCleanup;
  Client.addCleanup = (id, key, fn) => cleanups.set(key, fn);
  const row = { type: "moveToken", target: "token", name: "Zarg", path: "750, 610; 750, 660", speed: 2000, repeat: true, wait: true };
  reset();
  scene.tokens.get("zarg").uuid = "Z"; scene.tokens.get("zarg").y = 610 - 50;
  const t0 = Date.now();
  const r = await mv.execute(row, ctx());
  check("again and again: the event goes on at once, also with wait on", r.ok && r.repeat === true && Date.now() - t0 < 60);
  await new Promise(f => setTimeout(f, 420));
  const legs = docUpdates.filter(x => x.id === "zarg").map(x => x.change.y);
  check("again and again: it goes up and down", legs.length >= 3 && new Set(legs).size === 2, J(legs));
  // Halfway through a leg the drawn sprite is behind its document: the next walk's time is measured from the drawing.
  const zarg = scene.tokens.get("zarg");
  zarg.object = { x: 700, y: 585, destroyed: false };
  docUpdates.length = 0;
  await mv.execute({ ...row, repeat: false, path: "750, 835", speed: 1000 }, ctx());
  check("the next Move Token stops it and starts from where it is drawn", docUpdates.length === 1 && docUpdates[0].change.y === 785 && docUpdates[0].options.animation.duration === 200, J(docUpdates.map(d => [d.change, d.options.animation])));
  await new Promise(f => setTimeout(f, 300));
  check("and it stays stopped", docUpdates.length === 1);
  cleanups.get("pace:zarg")();
  check("the event's end leaves it where the later Move Token put it", docUpdates.length === 1 && zarg.y === 785);

  reset();
  const z2 = scene.tokens.get("zarg"); z2.uuid = "Z";
  await mv.execute(row, ctx());
  await new Promise(f => setTimeout(f, 150));
  cleanups.get("pace:zarg")();
  await new Promise(f => setTimeout(f, 20));
  const last = docUpdates.at(-1);
  check("no later Move Token: the event's end (or the GM's End) puts it back at its start", last.change.x === 700 && last.change.y === 600 && last.options.animate === false, J(last));
  const count = docUpdates.length;
  await new Promise(f => setTimeout(f, 300));
  check("and nothing moves after that", docUpdates.length === count);
  check("again and again: summary", / again and again$/.test(mv.summary(row)) && !/again/.test(mv.summary({ ...row, repeat: false })));
  Client.addCleanup = oldAdd;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
