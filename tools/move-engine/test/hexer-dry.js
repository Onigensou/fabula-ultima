"use strict";
// Hexer: every game take (moves/dl/hexer-game.js) as a DRY RUN of the game runtime in Node, on a stub board (caster + the
// plan's targets), with the plans scripts/hexer/hexer-anim.js hands over (soloSpec on a fake action result / row token).
//   node test/hexer-dry.js            every plan; exit 1 when one throws, never ends, a gated take has no gate, or a clip is missing
//   node test/hexer-dry.js hx_abyss -v one take (label prefix), its events
const path = require("path"), fs = require("fs"), os = require("os"), url = require("url");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const MOD = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "hexer");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["dl", "head"], ["dl", "hexer"], ["dl", "hexer-game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "hx_play" });
const hit = (n, miss = []) => Array.from({ length: n }, (_, i) => ({ tokenUuid: "t" + i, hit: !miss.includes(i), crit: false, amount: 20 }));
const T = (n) => Array.from({ length: n }, (_, i) => "t" + i);
const AR = (n, extra = {}) => ({ attacker: { tokenUuid: "k" }, targets: T(n), ...extra });
// [label, [variant, ar], targets in the board, outcomes, gated, camera]
const PLANS = [
  ["hx_acid hit 0 splash", [null, AR(1)], 1, hit(1), 1], ["hx_acid hit 2 splash", [null, AR(1, { preActivateTargets: { acid_splash: ["t1", "t2"] } })], 3, hit(1), 1],
  ["hx_acid miss 1 splash", [null, AR(1, { preActivateTargets: { acid_splash: ["t1"] } })], 2, hit(1, [0]), 1],
  ["hx_decay ally", [null, AR(1)], 1, null, 1], ["hx_decay self", [null, AR(0)], 0, null, 1],
  ["hx_blind hit", [null, AR(1)], 1, hit(1), 1], ["hx_blind miss", [null, AR(1)], 1, hit(1, [0]), 1],
  ...["Slow", "Dazed", "Weak", "Shaken"].map((s) => ["hx_det " + s, [null, AR(1, { preActivateMenuPicks: { det_menu: [s] } })], 1, hit(1), 1]),
  ["hx_det miss", [null, AR(1, { preActivateMenuPicks: { det_menu: ["Weak"] } })], 1, hit(1, [0]), 1],
  ["hx_muddle hit", [null, AR(1)], 1, hit(1), 1], ["hx_muddle miss", [null, AR(1)], 1, hit(1, [0]), 1],
  ["hx_plague weak", [null, AR(1, { preActivateMenuPicks: { plague_menu: ["Recover from Weak"] } })], 1, hit(1), 1],
  ["hx_plague shaken", [null, AR(1, { preActivateMenuPicks: { plague_menu: ["Recover from Shaken"] } })], 1, hit(1), 1],
  ["hx_press 3 one miss", [null, AR(3)], 3, hit(3, [1]), 1], ["hx_press 1", [null, AR(1)], 1, hit(1), 1],
  ["hx_blight slow", [null, AR(1, { preActivateMenuPicks: { blight_menu: ["Recover from Slow"] } })], 1, hit(1), 1],
  ["hx_blight dazed", [null, AR(1, { preActivateMenuPicks: { blight_menu: ["Recover from Dazed"] } })], 1, hit(1), 1],
  ["hx_mask ally", [null, AR(1)], 1, null, 1],
  ["hx_life ally→ally", [null, AR(0, { preActivateTargets: { tl_donor: ["t0"], tl_recv: ["t1"] } })], 2, null, 1],
  ["hx_life Hina→ally", [null, AR(0, { preActivateTargets: { tl_donor: ["k"], tl_recv: ["t0"] } })], 1, null, 1],
  ["hx_life ally→Hina", [null, AR(0, { preActivateTargets: { tl_donor: ["t0"], tl_recv: ["k"] } })], 1, null, 1],
  ["hx_venom ally", [null, AR(1)], 1, null, 1], ["hx_venom own (cast = none)", [null, AR(1, { targets: ["k"] })], 0, null, 0],
  ["hx_venom own free attack", ["hx_venom:atk", { attacker: { tokenUuid: "k" }, weapon: { weaponType: "sword" } }], 1, hit(1), 1],
  ["hx_abyss dis", ["hx_abyss:dis", null], 1, null, 1, 1], ["hx_abyss dread 1", ["hx_abyss:dread", null], 1, null, 1, 1],
  ["hx_abyss dread 3", ["hx_abyss:dread", null], 3, null, 1, 1], ["hx_abyss dread 3 (no camera)", ["hx_abyss:dread", null], 3, null, 1, 0],
  ["hx_contagion", ["hx_contagion", null], 2, null, 1], ["hx_lethal 3", ["hx_lethal", null], 3, null, 1], ["hx_lethal alone", ["hx_lethal", null], 1, null, 1],
  ["hx_hexfill", ["hx_hexfill", null], 0, null, 1],
  ["hx_hexburst 1d", ["hx_hexburst:h0d:mp5:a6", null], 1, null, 1], ["hx_hexburst 2 mixed", ["hx_hexburst:h0d1p:mp10:a6", null], 2, null, 1],
  ["hx_hexburst 4 same foe", ["hx_hexburst:h0p0d0p0d:mp20:a10", null], 1, null, 1], ["hx_hexburst 4 on 3 + self", ["hx_hexburst:h0d1p2dcp:mp20:a4", null], 3, null, 1],
  ["unknown", ["zzz", null], 0, null, 0],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {}, once() {} };
// the real clip table the build ships (missing = a key the moves ask for that the game script does not carry)
let CLIPS = null;
const assets = () => ({ clips: CLIPS, sfx: new Proxy({}, { get: (o, k) => (typeof k === "string" ? "x.ogg" : undefined), has: () => true }), sprites: {} });

async function run([label, , n, outcomes, , cam], variant) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, REST: { cx: 841, cy: 394 }, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); }, cam() {} }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1216, ...(cam ? { camera: true } : {}) }, assets: assets(), outcomes, strikes: [], variant } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 30000))]);
}
(async () => {
  // hexer-anim.js / hexer-anims.js are browser ES modules (.js): temp .mjs copies
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hexer-dry-"));
  fs.writeFileSync(path.join(dir, "hexer-anims.mjs"), rd(path.join(MOD, "hexer-anims.js")));
  fs.writeFileSync(path.join(dir, "hexer-anim.mjs"), rd(path.join(MOD, "hexer-anim.js")).replace('"./hexer-anims.js"', '"./hexer-anims.mjs"'));
  const H = await import(url.pathToFileURL(path.join(dir, "hexer-anim.mjs")).href), HA = await import(url.pathToFileURL(path.join(dir, "hexer-anims.mjs")).href);
  // the shipped clip table: every clip key the built script carries (its assets ride inside as escaped JSON)
  CLIPS = {}; for (const m of HA.HEX_SCRIPT.matchAll(/\\*"([a-zA-Z0-9_]+)\\*":\{\\*"url\\*"/g)) CLIPS[m[1]] = { url: "x", w: 300, h: 300, dur: 900, ax: .5, ay: .8, k: .55, impact: 300 };
  console.log("built clip table:", Object.keys(CLIPS).length, "clips");
  let bad = 0;
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try {
      const spec = await H.soloSpec({ family: "hexer", move: p[0].split(" ")[0] }, p[1][0], p[1][1], null);
      const want = p[0].startsWith("hx_abyss") ? "HEX_CAM_SCRIPT" : "HEX_SCRIPT";
      const carrier = !spec ? "none" : spec.script === HA[want] ? "ok" : "WRONG CARRIER";
      const plan = spec ? JSON.parse(spec.variant) : { m: "none" };
      const rep = await run(p, spec ? spec.variant : null);
      const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      const stand = beats.filter((b) => /^Stand-in/.test(b)), noGate = p[4] && rep.gate == null, miss = rep.trace.filter((e) => e.missing).map((e) => e.key);
      const ok = !stand.length && !noGate && !miss.length && (!spec || carrier === "ok") && !(p[0] === "unknown" && spec); if (!ok) bad++;
      console.log((ok ? "✓ " : "✗ ") + p[0].padEnd(30) + " end " + String(rep.end).padStart(5) + " ms · gate " + String(rep.gate).padStart(5) + " · " + beats.length + " beats · plan " + JSON.stringify({ ...plan, cfg: undefined, wpn: plan.wpn ? "…" : undefined })
        + (spec && spec.targetTokenUuids ? " · targets " + spec.targetTokenUuids.join(",") : "") + (carrier !== "ok" ? " · carrier " + carrier : "")
        + (stand.length ? " · STAND-IN " + stand.join(", ") : "") + (noGate ? " · NO GATE" : "") + (miss.length ? " · missing " + [...new Set(miss)].join(", ") : "") + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num", "hit"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || "") + (e.amount != null ? " " + e.amount : ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(30) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})();
