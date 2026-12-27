// Tests for Set Token's fades, Set Facing's "toward" and Jump To's styles, dust
// and party-relative points: the plain helpers, and what the GM side sends and
// writes. No game required.
// What this cannot check: anything drawn (the sprite copies, the dust clips, the
// tint blend on a mesh) or a socket between two clients — those are sandbox checks.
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

// ---------------------------------------------------------------------------
// Stand-ins
// ---------------------------------------------------------------------------
const registered = new Map();
const runs = [];
globalThis.window = globalThis;
console.debug = () => {};
globalThis.Hooks = { on: () => 0, once: () => 0, off: () => 0 };
globalThis.ui = { notifications: { warn: () => {}, error: () => {}, info: () => {} } };
window.oni = { EventSystem: {
  Logic: { toNumber: (v, d) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : d) },
  EventRegistry: { register: (d) => registered.set(d.type, d) },
  Client: { register: () => {}, run: (sourceId, kind, data) => runs.push({ kind, data }), addCleanup: () => {} },
  Flow: { wait: async () => true }
} };
const NAMED = {
  up: { dir: "up", side: null }, down: { dir: "down", side: null },
  left: { dir: "left", side: "left" }, right: { dir: "left", side: "right" },
  upLeft: { dir: "upLeft", side: "left" }, upRight: { dir: "upLeft", side: "right" },
  downLeft: { dir: "downLeft", side: "left" }, downRight: { dir: "downLeft", side: "right" }
};
globalThis.__ONI_SPRITE_FACING_RUNTIME__ = { NAMED_DIRECTIONS: NAMED };

for (const file of ["event-rows-token.js", "event-rows-jump.js"]) {
  vm.runInThisContext(readFileSync(resolve(HERE, file), "utf8"), { filename: file });
}
const RT = window.oni.EventSystem.RowsToken;
const Jump = window.oni.EventSystem.Jump;

// A 100 px grid scene: the party, Rakshasa and a marker. The scene's own area
// runs from (200, 200) to (1200, 900).
const updates = [];
function makeScene() {
  const scene = {
    id: "s1",
    grid: { size: 100 },
    dimensions: { sceneRect: { x: 200, y: 200, width: 1000, height: 700 } },
    tokens: null,
    async updateEmbeddedDocuments(kind, changes, options) {
      updates.push({ changes, options });
      for (const c of changes) {
        const doc = this.tokens.get(c._id);
        for (const [k, v] of Object.entries(c)) if (k !== "_id") doc[k] = v;
      }
    }
  };
  const doc = (id, name, x, y, hidden = false) => ({ id, name, x, y, width: 1, height: 1, hidden, actor: null, parent: scene });
  const docs = [doc("party", "Party", 1000, 400), doc("rak", "Rakshasa", 500, 600, true), doc("mark", "Land", 700, 300, true)];
  scene.tokens = { contents: docs, get: (id) => docs.find(d => d.id === id) ?? null };
  return scene;
}
let scene = makeScene();
globalThis.game = { scenes: { get: (id) => (id === scene.id ? scene : null) } };
const ctx = () => ({ sceneId: scene.id, tokenId: "party", tileId: "tile1" });
const reset = () => { scene = makeScene(); updates.length = 0; runs.length = 0; };

// ---------------------------------------------------------------------------
// Path points
// ---------------------------------------------------------------------------
check("party line: signed numbers", JSON.stringify(Jump.parsePartyOffset("party:+86,0")) === JSON.stringify({ anchor: "party", dx: 86, dy: 0 }));
check("party line: spaces, case, negatives and decimals", JSON.stringify(Jump.parsePartyOffset("  Party : -135 , +25.5 ")) === JSON.stringify({ anchor: "party", dx: -135, dy: 25.5 }));
check("self line: parsed with its anchor", JSON.stringify(Jump.parsePartyOffset("self:+10,+210")) === JSON.stringify({ anchor: "self", dx: 10, dy: 210 }));
check("party line: a marker name or a point is not one", Jump.parsePartyOffset("Party Spot") === null && Jump.parsePartyOffset("845, 562") === null);
check("party line: half a pair is not one", Jump.parsePartyOffset("party:86") === null);

const party = scene.tokens.get("party");   // centre (1050, 450)
const p1 = Jump.resolvePoint(scene, "party:+86,0", party);
check("party line: from the party's centre", p1?.x === 1136 && p1?.y === 450, JSON.stringify(p1));
const p2 = Jump.resolvePoint(scene, "party:-135,+25", party);
check("party line: Rakshasa's landing beside them", p2?.x === 915 && p2?.y === 475);
const p3 = Jump.resolvePoint(scene, "party:+400,-400", party);
check("party line: kept inside the scene's area", p3?.x === 1200 && p3?.y === 200, JSON.stringify(p3));
check("party line: no party token -> null (reported as missing)", Jump.resolvePoint(scene, "party:+86,0", null) === null);
const rakDoc = scene.tokens.get("rak");     // centre (550, 650)
const s1 = Jump.resolvePoint(scene, "self:+10,-210", party, rakDoc);
check("self line: from the jumper's own centre, not the party's", s1?.x === 560 && s1?.y === 440, JSON.stringify(s1));
check("self line: no jumper -> null", Jump.resolvePoint(scene, "self:+10,+210", party, null) === null);
check("plain points and markers still work", Jump.resolvePoint(scene, "845, 562")?.x === 845 && Jump.resolvePoint(scene, "land")?.x === 750);
check("a plain point is not clamped", Jump.resolvePoint(scene, "5000, 10")?.x === 5000);
check("clamp: a scene with no dimensions leaves the point", JSON.stringify(Jump.clampToScene({}, -5, 9)) === JSON.stringify({ x: -5, y: 9 }));

// ---------------------------------------------------------------------------
// Dust
// ---------------------------------------------------------------------------
check("dust size: a 260 px Asura takes off at 150", RT.dustSize(260, false) === 150);
check("dust size: and lands at 175", RT.dustSize(260, true) === 175);
check("dust size: a small party is held at 80", RT.dustSize(96, false) === 80 && RT.dustSize(96, true) === 80);
check("dust size: no height still makes dust", RT.dustSize(0, true) === 80 && RT.dustSize(undefined, false) === 80);
const launch = RT.dustPuffs(100, 200, 100, false);
const land = RT.dustPuffs(100, 200, 100, true);
check("dust: take-off is a ground spike and two side puffs", launch.length === 3
  && launch.filter(p => /dashsmoke_anim05/.test(p.src)).length === 1 && launch.filter(p => /smoke_anim14/.test(p.src)).length === 2);
check("dust: landing adds two low spikes", land.length === 5 && land.filter(p => /dashsmoke_anim05/.test(p.src)).length === 3);
const puffs = launch.filter(p => /smoke_anim14/.test(p.src));
check("dust: the left puff is mirrored, the right is not, both 42% out",
  puffs.some(p => p.x === 58 && p.mirror === true) && puffs.some(p => p.x === 142 && p.mirror === false));
check("dust: widths follow the size", launch[0].width === 125 && puffs[0].width === 95);

// ---------------------------------------------------------------------------
// Toward
// ---------------------------------------------------------------------------
const way = (dx, dy) => RT.towardFacing(dx, dy);
check("toward: right", way(100, 0).direction === "right" && way(100, 0).side === null);
check("toward: left", way(-100, 0).direction === "left");
check("toward: up-left and down-right", way(-100, -100).direction === "upLeft" && way(100, 100).direction === "downRight");
check("toward: straight down keeps its side", way(10, 100).direction === "down" && way(10, 100).side === null);
check("toward: down but well to the right mirrors right", way(30, 100).direction === "down" && way(30, 100).side === "right");
check("toward: up and to the left mirrors left", way(-30, -100).direction === "up" && way(-30, -100).side === "left");
check("toward: on top of it -> null", way(0, 0) === null);

check("tint: halfway from a silhouette to none", RT.mixColor(0x07060c, 0xffffff, 0.5) === 0x838386, RT.mixColor(0x07060c, 0xffffff, 0.5).toString(16));
check("tint: ends exact and clamps", RT.mixColor(0x07060c, 0xffffff, 1) === 0xffffff && RT.mixColor(0x07060c, 0xffffff, -1) === 0x07060c);

// ---------------------------------------------------------------------------
// Set Facing toward
// ---------------------------------------------------------------------------
{
  reset();
  const facing = registered.get("setFacing");
  // Rakshasa centre (550, 650), party (1050, 450): to its right, a little up.
  let r = await facing.execute({ target: "token", name: "Rakshasa", direction: "towardParty" }, ctx());
  const turn = runs.find(x => x.kind === "token.facing")?.data?.turns?.[0];
  check("facing: a named token turns toward the party", r.ok && turn?.tokenId === "rak" && turn.direction === "right", JSON.stringify(turn));
  const flags = updates[0]?.changes?.[0] ?? {};
  check("facing: it is saved (drawn direction and mirror side)",
    flags["flags.fabula-ultima-companion.facingDir"] === "left" && flags["flags.fabula-ultima-companion.facing"] === "right");

  reset();
  r = await facing.execute({ target: "party", name: "Rakshasa", direction: "towardToken" }, ctx());
  const t2 = runs.find(x => x.kind === "token.facing")?.data?.turns?.[0];
  check("facing: the party turns toward a named token", r.ok && t2?.tokenId === "party" && t2.direction === "left", JSON.stringify(t2));

  reset();
  r = await facing.execute({ target: "party", name: "Nobody", direction: "towardToken" }, ctx());
  check("facing: toward a missing token passes over", r.ok === false && !runs.length);
  r = await facing.execute({ target: "party", direction: "towardParty" }, ctx());
  check("facing: the party toward itself passes over", r.ok === false);
  r = await facing.execute({ target: "party", direction: "left" }, ctx());
  check("facing: a fixed direction still works", r.ok && runs.at(-1)?.data?.turns?.[0]?.direction === "left");
  // Spread out: "party" is the hidden party token, "members" is everybody's copy on screen (another party's copy stays put).
  r = await facing.execute({ target: "members", direction: "left" }, ctx());
  check("facing: everybody, not spread -> the party token", r.ok && runs.at(-1)?.data?.turns?.map(t => t.tokenId).join() === "party");
  const copy = (id, x, of) => ({ id, name: id, x, y: 400, width: 1, height: 1, actor: null, parent: scene, getFlag: (m, k) => (k === "spreadParty" ? { party: of } : undefined) });
  scene.tokens.contents.push(copy("hina", 100, "party"), copy("zarg", 900, "party"), copy("other", 900, "party2"));
  for (const d of scene.tokens.contents) d.getFlag ??= () => undefined;
  r = await facing.execute({ target: "members", name: "Rakshasa", direction: "towardToken" }, ctx());
  const all = runs.at(-1)?.data?.turns ?? [];
  check("facing: everybody on screen turns, each their own way", r.ok && all.map(t => `${t.tokenId}:${t.direction}`).join(" ") === "hina:downRight zarg:downLeft", JSON.stringify(all));
  r = await facing.execute({ target: "party", direction: "left" }, ctx());
  check("facing: the party alone is still the party token", runs.at(-1)?.data?.turns?.map(t => t.tokenId).join() === "party");
  reset();
  check("facing: summaries", facing.summary({ target: "token", name: "Rakshasa", direction: "towardParty" }) === "Rakshasa: toward the party"
    && facing.summary({ target: "party", name: "Rakshasa", direction: "towardToken" }) === "the party: toward Rakshasa");
}

// ---------------------------------------------------------------------------
// Set Token fades
// ---------------------------------------------------------------------------
{
  const setToken = registered.get("setToken");
  reset();
  let r = await setToken.execute({ name: "Rakshasa", visibility: "show", fadeMs: 260, risePx: 40, crouch: true, tint: "keep" }, ctx());
  const show = runs.find(x => x.kind === "token.show")?.data;
  check("show fade: every client is sent the fade for the hidden token", show?.tokenIds?.join() === "rak" && show.fadeMs === 260 && show.risePx === 40 && show.crouch === true);
  check("show fade: then the token is shown, once", r.ok && updates.length === 1 && updates[0].changes[0].hidden === false);

  reset();
  r = await setToken.execute({ name: "Rakshasa", visibility: "show", tint: "keep" }, ctx());
  check("show: no fade is as before (no client effect)", r.ok && !runs.length && updates[0].changes[0].hidden === false);

  reset();
  r = await setToken.execute({ name: "Rakshasa", visibility: "keep", tint: "clear", tintFadeMs: 1200 }, ctx());
  const tint = runs.find(x => x.kind === "token.tint")?.data;
  check("tint fade: clients blend to white over the time", tint?.to === 0xffffff && tint.ms === 1200 && tint.tokenIds.join() === "rak");
  check("tint fade: the tint is written at the end", updates.length === 1 && updates[0].changes[0]["texture.tint"] === "#ffffff");

  reset();
  await setToken.execute({ name: "Rakshasa", visibility: "show", tint: "set", color: "#07060c", tintFadeMs: 500 }, ctx());
  check("show + tint fade: shown first, tint after", updates.length === 2 && updates[0].changes[0].hidden === false && updates[1].changes[0]["texture.tint"] === "#07060c");

  reset();
  await setToken.execute({ name: "Rakshasa", visibility: "hide", tint: "clear", tintFadeMs: 500 }, ctx());
  check("hide + tint fade: hidden at the end, with the tint", updates.length === 1 && updates[0].changes[0].hidden === true && updates[0].changes[0]["texture.tint"] === "#ffffff");

  check("set token: summary names the fades",
    setToken.summary({ name: "Asura", visibility: "show", fadeMs: 260, risePx: 40, crouch: true, tint: "clear", tintFadeMs: 1200 })
      === "Asura, show, fade in 260 ms rising 40 px into a crouch, no tint, tint fade 1200 ms");
}

// ---------------------------------------------------------------------------
// Jump To styles
// ---------------------------------------------------------------------------
{
  const jumpTo = registered.get("jumpTo");
  reset();
  // The party dodges sideways from where it stands.
  let r = await jumpTo.execute({ target: "party", path: "party:+86,0", hopMs: 380, pauseMs: 0, dust: "both" }, ctx());
  const hop = runs.find(x => x.kind === "jump.hop")?.data;
  const p = scene.tokens.get("party");
  check("dodge: the party hops to party:+86,0", r.ok && p.x === 1086 && p.y === 400, `${p.x},${p.y}`);
  check("dodge: the hop carries the dust and faces its way", hop?.dust === "both" && hop.face === true && hop.to.x === 1136);

  reset();
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", path: "party:-135,+25", style: "dropIn", dust: "landing" }, ctx());
  const rak = scene.tokens.get("rak");
  const drop = runs.find(x => x.kind === "jump.dropIn")?.data;
  check("drop in: put on the point while hidden, then shown", r.ok && updates.length === 2
    && updates[0].changes[0].hidden === true && updates[0].changes[0].x === 865 && updates[0].changes[0].y === 425
    && updates[1].changes[0].hidden === false && rak.hidden === false, JSON.stringify(updates.map(u => u.changes[0])));
  check("drop in: no camera pan or slide", updates[0].options?.animate === false && updates[0].options?.pan === false);
  check("drop in: every client is sent the fall", drop?.to?.x === 915 && drop.to.y === 475 && drop.dust === "landing");

  reset();
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", path: "", style: "dropIn" }, ctx());
  check("drop in: no point is skipped", r.ok === false && r.reason === "noPoint" && !updates.length);

  // Slip: off a rolling stone into the water, each to its own spot.
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa, Party", path: "self:+40,+30", style: "slip",
    takeoffSrc: "Liquid.ogg", landSrc: "Splash.ogg" }, ctx());
  const slips = runs.filter(x => x.kind === "jump.slip").map(x => x.data);
  check("slip: every client is sent one slip per token, each from where it stands",
    r.ok && slips.length === 2 && slips[0].from.x === 550 && slips[0].to.x === 590 && slips[0].to.y === 680
    && slips[1].from.x === 1050 && slips[1].to.x === 1090, JSON.stringify(slips.map(s => [s.from, s.to])));
  check("slip: the sounds go with it (wobble, then the splash)", slips[0].takeoffSrc === "Liquid.ogg" && slips[0].landSrc === "Splash.ogg");
  check("slip: each token is moved once, at the end of the tumble, with no slide or pan",
    updates.length === 1 && updates[0].changes.length === 2 && scene.tokens.get("rak").x === 540 && scene.tokens.get("rak").y === 630
    && scene.tokens.get("party").x === 1040 && updates[0].options?.animate === false && updates[0].options?.pan === false,
    JSON.stringify(updates.map(u => u.changes)));
  check("slip: the tumble's angles match the mockup (wobble, 28° lean, upright again)",
    Math.abs(Jump.slipAngle(0, 1)) < 1e-9
    && Math.abs(Jump.slipAngle(Jump.SLIP.wobMs + Jump.SLIP.fallMs - 1e-6, 1) - 28) < 0.1
    && Math.abs(Jump.slipAngle(Jump.SLIP.wobMs + Jump.SLIP.fallMs - 1e-6, -1) + 28) < 0.1
    && Math.abs(Jump.slipAngle(Jump.SLIP_MS, 1)) < 1e-9
    && Jump.SLIP_MS === 1120);
  check("slip: the summary says it", jumpTo.summary({ target: "party", style: "slip", path: "self:+40,+30" }) === "the party slips and tumbles to self:+40,+30");

  reset();
  r = await jumpTo.execute({ target: "party", path: "", style: "slip" }, ctx());
  check("slip: no point is skipped", r.ok === false && r.reason === "noPoint" && !updates.length);

  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", style: "leapOut", dust: "takeoff" }, ctx());
  const leap = runs.find(x => x.kind === "jump.leapOut")?.data;
  const rak2 = scene.tokens.get("rak");
  check("leap out: clients leap, then the token is hidden where it stood", r.ok && leap?.tokenId === "rak" && leap.dust === "takeoff"
    && rak2.hidden === true && rak2.x === 500 && rak2.y === 600);

  // Rakshasa Defeated: from wherever he stands, a hop into the pit that fades and lands hidden.
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", path: "Land\nself:+10,+210", hopMs: 600, pauseMs: 0, fadeOut: true }, ctx());
  const hops = runs.filter(x => x.kind === "jump.hop").map(x => x.data);
  const rak3 = scene.tokens.get("rak");
  check("vanish: only the last hop fades", r.ok && hops.length === 2 && hops[0].fadeOut === false && hops[1].fadeOut === true, JSON.stringify(hops.map(h => h.fadeOut)));
  check("vanish: self: is measured from where he stood when the row started (500+50+10, 600+50+210)",
    hops[1]?.to?.x === 560 && hops[1].to.y === 860, JSON.stringify(hops[1]?.to));
  check("vanish: the last landing hides him in the same update, the first does not",
    updates.length === 2 && updates[0].changes[0].hidden === undefined && updates[1].changes[0].hidden === true && rak3.hidden === true,
    JSON.stringify(updates.map(u => u.changes[0])));
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", path: "self:+10,+210", hopMs: 600 }, ctx());
  check("vanish: off by default, the token stays shown", r.ok && scene.tokens.get("rak").hidden === false && runs.find(x => x.kind === "jump.hop")?.data.fadeOut === false);
  check("jump to: fadeOut defaults to false and shows in the summary", jumpTo.defaultData.fadeOut === false
    && jumpTo.summary({ target: "token", name: "Rakshasa", path: "self:+10,+210", fadeOut: true }) === "Rakshasa → self:+10,+210, fading out");

  check("jump to: summaries", jumpTo.summary({ target: "token", name: "Asura", style: "leapOut" }) === "Asura leaps out of view"
    && jumpTo.summary({ target: "token", name: "Asura", style: "dropIn", path: "Land", dust: "landing" }) === "Asura drops in at Land, dust at landing"
    && jumpTo.summary({ target: "party", path: "Stone 01\nStone 02" }) === "the party → Stone 01 → Stone 02");

  const media = jumpTo.mediaOf({ style: "dropIn", dust: "both", takeoffSrc: "a.wav", landSrc: "b.wav", path: "x\ny" });
  check("jump to: a drop in warms up only the landing dust and sound", media.length === 6 && media[0] === "b.wav");
  const hopMedia = jumpTo.mediaOf({ style: "hop", dust: "takeoff", takeoffSrc: "a.wav", landSrc: "", path: "x\ny" });
  check("jump to: a hop warms up take-off dust once per hop", hopMedia.length === 7);
  check("jump to: defaults are hop and no dust", jumpTo.defaultData.style === "hop" && jumpTo.defaultData.dust === "none");

  // Deva: teleport hops along the path, the last one vanishing.
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", style: "teleport", path: "Land\nself:+10,+210", pauseMs: 0, fadeOut: true, takeoffSrc: "t.ogg" }, ctx());
  const tps = runs.filter(x => x.kind === "jump.teleport").map(x => x.data);
  check("teleport: one teleport per path line, no hops", r.ok && tps.length === 2 && !runs.some(x => x.kind === "jump.hop"), JSON.stringify(runs.map(x => x.kind)));
  check("teleport: only the last one vanishes and lands hidden", tps[0].fadeOut === false && tps[1].fadeOut === true
    && updates.length === 2 && updates[0].changes[0].hidden === undefined && updates[1].changes[0].hidden === true
    && updates[0].options?.animate === false, JSON.stringify(updates.map(u => u.changes[0])));
  check("teleport: the sound rides along", tps[0].takeoffSrc === "t.ogg");
  check("teleport: summary", jumpTo.summary({ target: "token", name: "Deva", style: "teleport", path: "Palm\nFront" }) === "Deva teleports → Palm → Front");

  // Deva leaves: levitate straight up, flash + sound near the top, hidden where she stood.
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", style: "levitate", path: "", riseMs: 900, risePx: 400, landSrc: "f.ogg" }, ctx());
  const lev = runs.find(x => x.kind === "jump.levitate")?.data;
  const flash = runs.find(x => x.kind === "screen.effect")?.data;
  const snd = runs.find(x => x.kind === "sound.play")?.data;
  const rak4 = scene.tokens.get("rak");
  check("levitate: clients float it up with the camera following", r.ok && lev?.riseMs === 900 && lev.risePx === 400 && lev.follow === true);
  check("levitate: a white flash and the end sound before it hides", flash?.effect === "flash" && flash.color === "#ffffff" && snd?.src === "f.ogg"
    && runs.findIndex(x => x.kind === "screen.effect") < runs.length);
  check("levitate: hidden where it stood", rak4.hidden === true && rak4.x === 500 && rak4.y === 600 && updates.length === 1);
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", style: "levitate", flashColor: "", riseMs: 300 }, ctx());
  check("levitate: an empty flash colour means no flash", r.ok && !runs.some(x => x.kind === "screen.effect"));
  check("levitate: summary", jumpTo.summary({ target: "token", name: "Deva", style: "levitate" }) === "Deva levitates up out of view into a flash");

  // Sacrificial Altar: beam + spin + pulled up. The GM waits out the beam and the
  // spin, then flashes as the token leaves the top (84 % into the pull).
  const waits = [];
  const realWait = window.oni.EventSystem.Flow.wait;
  window.oni.EventSystem.Flow.wait = async (id, ms) => { waits.push(ms); return true; };
  reset();
  scene.tokens.get("rak").hidden = false;
  r = await jumpTo.execute({ target: "token", name: "Rakshasa", style: "levitate", riseMs: 1500, risePx: 650, beam: "violet", spin: true, curve: "suck",
    beamSoundSrc: "saint3.ogg", takeoffSrc: "saint1.ogg", glowColor: "#e1d2ff" }, { ...ctx(), tileId: "tile1" });
  const asc = runs.find(x => x.kind === "jump.levitate")?.data;
  check("ascend: the clients get beam, spin, curve, sounds and glow", r.ok && asc?.beam === "violet" && asc.spin === true && asc.spinMs === 2100
    && asc.curve === "suck" && asc.beamSoundSrc === "saint3.ogg" && asc.takeoffSrc === "saint1.ogg" && asc.glowColor === "#e1d2ff", JSON.stringify(asc));
  check("ascend: GM waits beam (1300) + spin (2100), then 84 % of the pull, then the rest", waits[0] === 3400 && waits[1] === 1260 && waits[2] === 60 && waits[3] === 180, JSON.stringify(waits));
  check("ascend: still flashes and hides", runs.some(x => x.kind === "screen.effect") && scene.tokens.get("rak").hidden === true);
  check("ascend: summary names the extras", jumpTo.summary({ target: "party", style: "levitate", beam: "violet", spin: true, curve: "suck" }) === "the party levitates up out of view (in a violet beam, spinning, pulled up) into a flash");
  check("ascend: the beam clip is preloaded", jumpTo.mediaOf({ style: "levitate", beam: "gold", beamSoundSrc: "b.ogg" }).some(s => /117_light_pillar_1\.webm$/.test(s)));
  waits.length = 0; reset();
  scene.tokens.get("rak").hidden = false;
  await jumpTo.execute({ target: "token", name: "Rakshasa", style: "levitate", riseMs: 900, risePx: 400 }, { ...ctx(), tileId: "tile1" });
  check("ascend: a plain levitate paces as before (no pre-wait, flash 550 before the end)", waits[0] === 350 && waits.length === 3, JSON.stringify(waits));
  const plain = runs.find(x => x.kind === "jump.levitate")?.data;
  check("ascend: a plain levitate sends no beam or spin", plain?.beam === "none" && plain.spin === false && plain.curve === "smooth");
  window.oni.EventSystem.Flow.wait = realWait;
}

// ---------------------------------------------------------------------------
// Set Token picture (pose): keep the original once, put it back on Restore
// ---------------------------------------------------------------------------
{
  const MOD = "fabula-ultima-companion";
  // Applies dotted keys the way Foundry does, "-=key" deleting.
  const apply = (doc, fields) => {
    for (const [path, value] of Object.entries(fields)) {
      const parts = path.split(".");
      let at = doc;
      for (const p of parts.slice(0, -1)) at = (at[p] ??= {});
      const last = parts.at(-1);
      if (last.startsWith("-=")) delete at[last.slice(2)];
      else at[last] = value;
    }
    return doc;
  };
  const boss = () => ({ id: "asura", texture: { src: "art/Asura.png", scaleX: 1 }, flags: {} });
  const P = RT.poseUpdate;

  check("pose: keep does nothing", JSON.stringify(P(boss(), "keep", "x.png")) === "{}");
  check("pose: change with no file does nothing", JSON.stringify(P(boss(), "set", "  ")) === "{}");
  check("pose: restore with nothing stored does nothing", JSON.stringify(P(boss(), "restore")) === "{}");

  const d = boss();
  const first = P(d, "set", " art/Asura_Defeated.png ");
  apply(d, first);
  check("pose: change swaps the picture", d.texture.src === "art/Asura_Defeated.png", JSON.stringify(first));
  check("pose: the first change keeps the original image and the lock as it was",
    d.flags[MOD].poseOriginal?.src === "art/Asura.png" && d.flags[MOD].poseOriginal?.facingLocked === null, JSON.stringify(d.flags));
  check("pose: while posed the facing system is told never to turn it", d.flags[MOD].facingLocked === true);

  apply(d, P(d, "set", "art/Asura_Kneel2.png"));
  check("pose: a second change keeps the FIRST original", d.texture.src === "art/Asura_Kneel2.png" && d.flags[MOD].poseOriginal.src === "art/Asura.png");

  apply(d, P(d, "restore"));
  check("pose: restore puts the original back", d.texture.src === "art/Asura.png");
  check("pose: restore clears the stored original and the lock it added",
    !("poseOriginal" in d.flags[MOD]) && !("facingLocked" in d.flags[MOD]), JSON.stringify(d.flags));
  check("pose: a second restore does nothing", JSON.stringify(P(d, "restore")) === "{}");

  const locked = boss();
  locked.flags[MOD] = { facingLocked: true };
  apply(locked, P(locked, "set", "p.png"));
  apply(locked, P(locked, "restore"));
  check("pose: a token marked never turns stays marked after restore", locked.flags[MOD].facingLocked === true && locked.texture.src === "art/Asura.png");
  const unlocked = boss();
  unlocked.flags[MOD] = { facingLocked: false };
  apply(unlocked, P(unlocked, "set", "p.png"));
  apply(unlocked, P(unlocked, "restore"));
  check("pose: an explicit false lock comes back as false", unlocked.flags[MOD].facingLocked === false);

  // The row
  reset();
  const setToken = registered.get("setToken");
  check("set token: picture defaults to leave as it is", setToken.defaultData.picture === "keep" && setToken.defaultData.pictureSrc === "");
  const rak = scene.tokens.get("rak");
  rak.texture = { src: "art/Rakshasa.png" };
  rak.flags = {};
  let r = await setToken.execute({ name: "Rakshasa", visibility: "keep", tint: "keep", picture: "set", pictureSrc: "art/Rak_Defeated.png" }, ctx());
  const sent = updates[0]?.changes?.[0] ?? {};
  check("set token: change picture writes the picture and the original in one update",
    r.ok && r.changed === 1 && updates.length === 1 && sent["texture.src"] === "art/Rak_Defeated.png"
    && sent[`flags.${MOD}.poseOriginal`]?.src === "art/Rakshasa.png" && sent[`flags.${MOD}.facingLocked`] === true, JSON.stringify(sent));

  reset();
  const rak2 = scene.tokens.get("rak");
  rak2.texture = { src: "art/Rak_Defeated.png" };
  rak2.flags = { [MOD]: { poseOriginal: { src: "art/Rakshasa.png", facingLocked: null }, facingLocked: true } };
  await setToken.execute({ name: "Rakshasa", visibility: "hide", tint: "keep", picture: "restore" }, ctx());
  const back = updates[0]?.changes?.[0] ?? {};
  check("set token: hide and restore go out together", back.hidden === true && back["texture.src"] === "art/Rakshasa.png"
    && back[`flags.${MOD}.-=poseOriginal`] === null && back[`flags.${MOD}.-=facingLocked`] === null, JSON.stringify(back));

  reset();
  r = await setToken.execute({ name: "Rakshasa", visibility: "keep", tint: "keep" }, ctx());
  check("set token: an old row with no picture field writes nothing, as before", r.changed === 0 && updates.length === 0);
  reset();
  await setToken.execute({ name: "Rakshasa", visibility: "show", tint: "keep" }, ctx());
  check("set token: an old show row sends only hidden", JSON.stringify(Object.keys(updates[0]?.changes?.[0] ?? {})) === JSON.stringify(["_id", "hidden"]), JSON.stringify(updates[0]));

  check("set token: summary names the picture",
    setToken.summary({ name: "Asura", visibility: "keep", picture: "set", pictureSrc: "a/b/Asura_Defeated.png" }) === "Asura, picture Asura_Defeated.png"
    && setToken.summary({ name: "Asura", visibility: "hide", picture: "restore" }) === "Asura, hide, picture restored");
  check("set token: a still picture is warmed up; a clip is not",
    JSON.stringify(setToken.mediaOf({ name: "Asura", picture: "set", pictureSrc: "p.png" })) === '["p.png"]'
    && setToken.mediaOf({ name: "Asura", picture: "set", pictureSrc: "p.webm" }).length === 0
    && setToken.mediaOf({ name: "Asura" }).length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
console.log(fail ? `${fail} FAILED` : "all passed");
process.exitCode = fail ? 1 : 0;
